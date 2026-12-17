/**
 * Race strategy: turn a finish target ("sub 9:00") into a timed plan.
 *
 * Model
 *   - The course is cut into bins of `binM` metres (default 100 m).
 *   - Each bin costs  time = flatPace × km × gradeFactor(grade) × fatigue(x)
 *       gradeFactor: Minetti et al. (2002) energy cost of running vs grade,
 *                    normalised to flat (3.6 J/kg/m), with descents capped by
 *                    trail technicality (you cannot descend a rocky trail at the
 *                    speed the energy curve allows).
 *       fatigue:     linear drift, 1 at the start → 1 + fatigue at the finish.
 *   - Aid-station stops are added at each checkpoint.
 *   The total is linear in flatPace, so for a target time there is exactly one
 *   flat-equivalent pace that hits it: everything else derives from that.
 */
import { indexAtKm } from './profile.js';
import { sunTimes, guessUtcOffset, darkSections, fmtMinutes } from './daylight.js';
import { weatherSummary } from './weather.js';
import { analyze as analyzeCourse } from './analyze.js';
import {
  registerReferenceDeps, resolveRunner, physiologyForPlan, autoCap, vo2At, speedForVo2, intensityForHr, sustainableIntensity, REST_VO2,
} from './physiology.js';

// ------------------------------------------------------------------ options
export const TECHNICALITY = Object.freeze({
  smooth: 0.7,      // road / gravel: descend up to ~1.4× flat speed
  mixed: 0.8,       // typical trail: up to 1.25×
  technical: 0.95,  // rocky / steep / muddy: barely faster than flat
});

export const STRATEGY_DEFAULTS = Object.freeze({
  targetSec: null,        // finish target (s) — or give flatPaceSec instead
  flatPaceSec: null,      // flat-equivalent pace (s/km) — "what if" mode
  startTime: '05:00',     // race start, clock time
  stopProfile: 'typical', // racer | typical | relaxed — see STOP_PROFILES
  stationTypes: {},       // { 'CP C2': 'major', ... } water | aid | major (default aid)
  stopMinutes: {},        // per-station override in minutes: { 'CP C2': 8 }
  stopSec: null,          // legacy: one fixed stop for every station (overrides the profile)
  fatigue: 0.10,          // split strategy: + positive split (slowdown by 90 % of the course, half uphill), 0 even, − negative split
  climbEffort: 0,         // runner type: −1 conserve on climbs · 0 balanced · +1 push on climbs (Garmin "uphill effort")
  legTimes: {},           // fixed moving time (s) per leg, keyed by leg end ('CP C2', or '__finish'); the rest rebalances
  date: null,             // race date 'YYYY-MM-DD' (daylight, weather)
  utcOffset: null,        // hours; default: guessed from longitude
  weather: null,          // [{key, tempC, apparentC, precipProb, precipMm, windKmh}] from fetchLegWeather()
  weatherMeta: null,      // {kind: 'forecast'|'recorded'|'last-year', date}
  timeLimitSec: null,     // race time limit, for the finish margin
  runner: null,           // { weightKg, packKg, age, hrRest, hrMax, vo2max, recent: {km, sec} } — see physiology.js
  hrCap: null,            // null | 'auto' | bpm: slow any section whose estimated HR would pass the cap; the rest rebalances
  predict: true,          // with a runner VO2max: also estimate the finish time your fitness supports
  descentFloor: null,     // override the descent time floor (default: from technicality) — descending skill
  holdShift: 0,           // shift of the intensity runners hold (fitness estimate only) — durability / uncertainty
  technicality: 'mixed',
  binM: 100,
  carbsPerHour: 60,       // g
  fluidPerHour: 500,      // ml
  sodiumPerHour: 400,     // mg
  lang: 'vi',
});

/**
 * Movement modes. Uphill, the choice depends on grade AND speed: walking is
 * more economical than running on steep grades for almost everyone, and a
 * "run" slower than brisk walking (~1.5–1.6 m/s, the most economical walking
 * speed on the flat) wastes energy (Ortiz 2017; Giovanelli 2015; via CTS).
 */
export const MODES = Object.freeze({
  hike: 15,         // ≥ 15 %: power-hike whatever the speed
  mixed: 6,         // 6–15 %: run/walk, or hike when slower than walkSpeed
  walkSpeed: 1.6,   // m/s
  steepDown: -12,   // ≤ −12 %: controlled descent
});

/** Mode for a stretch at `grade` % travelled at `speedMs` m/s (speed optional). */
export function modeFor(grade, speedMs = Infinity) {
  if (grade >= MODES.hike) return 'hike';
  if (grade >= MODES.mixed) return speedMs < MODES.walkSpeed ? 'hike' : 'mixed';
  if (grade <= MODES.steepDown) return 'steepDown';
  if (grade < -2) return 'down';
  return 'run';
}
/** Grade-only mode (kept for compatibility). */
export const modeForGrade = (g) => modeFor(g);

/**
 * Aid-station stop time (minutes) by runner style and station type.
 * Coaching guidance: ~2–4 min at a medium (food) station, 5–10 min at a major
 * one (gear change, food, medical); time-focused runners barely stop, first-
 * timers build in margin (CT Yeh; CTS; UltraSignup). Stops grow later in the
 * race (more to eat and fix, slower decisions) — STOP_LATE is an assumption.
 */
export const STOP_PROFILES = Object.freeze({
  racer:   { water: 0.5, aid: 1.5, major: 4 },
  typical: { water: 1,   aid: 3,   major: 7 },
  relaxed: { water: 2,   aid: 5,   major: 12 },
});
export const STOP_LATE = 0.3;          // +30 % by the finish
export const STATION_TYPES = ['water', 'aid', 'major'];

/** Planned stop (seconds) at a station of `type`, `progress` (0–1) into the race. */
export function stopSecFor(profile, type, progress) {
  const p = STOP_PROFILES[profile] || STOP_PROFILES.typical;
  return (p[type] ?? p.aid) * 60 * (1 + STOP_LATE * progress);
}

/** Fatigue shape: ramps to its maximum at 90 % of the course, then plateaus (end-spurt
 *  in the last 10 %), and is halved uphill, where studies find about half the speed
 *  loss of flat and downhill sections (Kerhervé et al. 2015, 2016). */
export const FATIGUE_PLATEAU = 0.9;
/** Runner type: each step of climbEffort changes the extra cost of climbing by 15 %. */
export const CLIMB_EFFORT_STEP = 0.15;
export const FINISH_KEY = '__finish';
export const UPHILL_FATIGUE = 0.5;

// ------------------------------------------------------------- grade model
/** Minetti 2002: energy cost of running (J/kg/m) at gradient i (fraction). */
export function minettiCost(i) {
  return 155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + 3.6;
}

/** Time multiplier vs flat at `grade` %, with a floor for descents. */
export function gradeFactor(grade, downhillFloor = TECHNICALITY.mixed) {
  const i = Math.max(-0.45, Math.min(0.45, grade / 100));
  return Math.max(downhillFloor, minettiCost(i) / 3.6);
}

// ------------------------------------------------------------------ helpers
/** Parse "9", "9:30", "9h30", "sub 9:30", "09:30:00" → seconds. */
export function parseDuration(text) {
  const t = String(text ?? '').toLowerCase().replace(/sub|under|<|dưới/g, '').trim();
  const m = t.match(/^(\d+)(?:\s*[:h]\s*(\d{1,2})?)?(?:\s*[:m]\s*(\d{1,2})?)?\s*s?$/);
  if (!m) return NaN;
  return (+m[1]) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0));
}

/** Parse a pace "6:30" (min/km) → seconds per km. */
export function parsePace(text) {
  const m = String(text ?? '').trim().match(/^(\d+)(?::(\d{1,2}))?$/);
  return m ? (+m[1]) * 60 + (+(m[2] || 0)) : NaN;
}

/** Seconds → "h:mm" (or "h:mm:ss" with seconds=true). */
export function fmtDuration(sec, seconds = false) {
  if (!isFinite(sec)) return '–';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return seconds ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${h}:${String(m).padStart(2, '0')}`;
}

/** Seconds per km → "m:ss". */
export function fmtPace(secPerKm) {
  if (!isFinite(secPerKm)) return '–';
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Clock time "HH:MM" after `startTime` + `sec`; days beyond the first get "+1". */
export function fmtClock(startTime, sec) {
  const [h, m] = String(startTime || '00:00').split(':').map(Number);
  const total = (h || 0) * 60 + (m || 0) + Math.round(sec / 60);
  const day = Math.floor(total / 1440), mm = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}${day > 0 ? ` +${day}` : ''}`;
}

// --------------------------------------------------------------------- plan
/**
 * @typedef {object} Leg  stretch between two consecutive aid stations
 * @property {string} from
 * @property {string} to
 * @property {number} startKm
 * @property {number} endKm
 * @property {number} distKm
 * @property {number} up       m
 * @property {number} down     m
 * @property {number} movingSec
 * @property {number} stopSec  stop at the end of the leg (0 at the finish)
 * @property {number} arriveSec elapsed time on arrival
 * @property {string} arriveClock
 * @property {number} paceSec  average moving pace (s/km)
 * @property {{run:number, mixed:number, hike:number, down:number, steepDown:number}} modeSec
 * @property {{carbsG:number, fluidMl:number, sodiumMg:number}} fuel  needs for the leg
 */

/**
 * Build a race plan.
 * @param {import('./analyze.js').Analysis} analysis
 * @param {Partial<typeof STRATEGY_DEFAULTS>} options  needs targetSec or flatPaceSec
 */
export function planRace(analysis, options = {}) {
  const o = { ...STRATEGY_DEFAULTS, ...options };
  const prof = analysis.profile, e = prof.eleSmooth, dist = prof.dist;
  const n = e.length;
  const L = dist[n - 1];  // end of the 10 m grid (≤ 10 m short of profile.total): bins cover exactly [0, L]
  // descent time floor: from the terrain, or set directly (descending skill)
  const floor = o.descentFloor ?? TECHNICALITY[o.technicality] ?? TECHNICALITY.mixed;

  // 1a. aid stations = checkpoints strictly inside the course
  //    each with its own stop: override > fixed stopSec > runner style × station type × lateness
  const aid = (analysis.waypoints || []).filter(w => w.km > 0.2 && w.km < L / 1000 - 0.2).map((w) => {
    const type = STATION_TYPES.includes(o.stationTypes[w.name]) ? o.stationTypes[w.name] : 'aid';
    const override = +o.stopMinutes[w.name];
    const stopSec = Number.isFinite(override) && o.stopMinutes[w.name] !== '' && o.stopMinutes[w.name] != null ? override * 60
      : o.stopSec != null ? o.stopSec
      : stopSecFor(o.stopProfile, type, w.km * 1000 / L);
    return { ...w, type, stopSec };
  });
  const stopsSec = aid.reduce((t, w) => t + w.stopSec, 0);

  // 1. bins with their weight (time per second of flat pace); bins break exactly at aid stations
  const cuts = aid.map(w => Math.round(w.km * 1000 / prof.step)).filter(i => i > 0 && i < n - 1).sort((x, y) => x - y);
  const w = Math.max(1, Math.round(o.binM / prof.step));
  const bins = [];
  let totalWeight = 0;
  const climbK = 1 - CLIMB_EFFORT_STEP * Math.max(-1, Math.min(1, +o.climbEffort || 0));
  for (let a = 0, c = 0; a < n - 1;) {
    while (c < cuts.length && cuts[c] <= a) c++;
    const b = Math.min(n - 1, a + w, c < cuts.length ? cuts[c] : Infinity);
    const len = dist[b] - dist[a];
    if (len > 0) {
      const grade = (e[b] - e[a]) / len * 100;
      const base = gradeFactor(grade, floor);
      // runner type: push (+1) shrinks the uphill premium, conserve (−1) grows it; the solve rebalances the rest
      const factor = grade >= 2.5 ? 1 + (base - 1) * climbK : base;
      const x = Math.min(1, ((dist[a] + dist[b]) / 2) / (FATIGUE_PLATEAU * L));
      const fat = 1 + o.fatigue * x * (grade >= 2.5 ? UPHILL_FATIGUE : 1);
      const weight = len / 1000 * factor * fat;
      bins.push({ i0: a, i1: b, startM: dist[a], endM: dist[b], grade, base, factor, fat, weight, mode: modeFor(grade) });
      totalWeight += weight;
    }
    a = b;
  }


  // 2b. legs: which leg each bin belongs to, and any leg with a fixed ("locked") moving time
  const legKeys = [...aid.map(w => w.name), FINISH_KEY];
  const legEnds = [...aid.map(w => dist[Math.round(w.km * 1000 / prof.step)]), L];
  const legW = legKeys.map(() => 0);
  for (const bn of bins) {
    const mid = (bn.startM + bn.endM) / 2;
    let k = 0;
    while (k < legEnds.length - 1 && mid > legEnds[k]) k++;
    bn.leg = k;
    legW[k] += bn.weight;
  }
  const locked = legKeys.map(key => { const v = +o.legTimes[key]; return Number.isFinite(v) && v > 0 ? v : null; });
  const lockedSec = locked.reduce((t, v) => t + (v || 0), 0);
  const lockedW = legW.reduce((t, w, k) => t + (locked[k] ? w : 0), 0);

  // 3. solve for the flat-equivalent pace (over the legs that are not locked)
  let flatPace;
  if (o.targetSec) {
    const moving = o.targetSec - stopsSec - lockedSec;
    if (o.targetSec - stopsSec <= 0) throw new Error('Target is shorter than the aid-station stops');
    if (totalWeight - lockedW > 1e-9) {
      if (moving <= 0) throw new Error('Locked legs leave no time for the rest of the course');
      flatPace = moving / (totalWeight - lockedW);
    } else flatPace = lockedSec / lockedW;              // every leg locked: target is ignored
  } else if (o.flatPaceSec) {
    flatPace = o.flatPaceSec;
  } else throw new Error('Give targetSec or flatPaceSec');
  const legScale = legW.map((w, k) => (locked[k] && w > 0 ? locked[k] / (w * flatPace) : 1));

  // 3b. heart-rate cap: sections that would push HR above the cap get the time they take AT the cap;
  //     the remaining (unlocked, uncapped) sections share what is left of the target
  const runner = resolveRunner(o.runner);
  let capBpm = null, capOk = null;
  if (o.hrCap && runner && runner.hasHR && runner.hasFitness && o.targetSec) {
    capBpm = o.hrCap === 'auto' ? autoCap(runner, o.targetSec / 60) : Math.round(+o.hrCap);
    const cap = new Map();
    let fp = flatPace;
    capOk = true;
    for (let it = 0; it < 10; it++) {
      let t = 0, changed = false;
      bins.forEach((bn, j) => {
        const len = bn.endM - bn.startM;
        const sec = cap.has(j) ? cap.get(j) : bn.weight * fp * legScale[bn.leg];
        if (!locked[bn.leg] && !cap.has(j)) {
          const tm = (t + sec / 2) / 60;
          const vo2cap = REST_VO2 + intensityForHr(capBpm, tm, runner) * (runner.vo2max - REST_VO2);
          if (vo2At(bn.grade, len / sec, runner.load, o.technicality, tm) > vo2cap + 1e-6) {
            cap.set(j, len / speedForVo2(bn.grade, vo2cap, runner.load, o.technicality, tm)); changed = true;
          }
        }
        t += cap.has(j) ? cap.get(j) : sec;
      });
      if (!changed) break;
      let capSec = 0, capW = 0;
      cap.forEach((sec, j) => { capSec += sec; capW += bins[j].weight; });
      const rem = o.targetSec - stopsSec - lockedSec - capSec, remW = totalWeight - lockedW - capW;
      if (rem <= 0 || remW <= 1e-9) { capOk = false; break; }
      fp = rem / remW;
    }
    if (capOk) { flatPace = fp; cap.forEach((sec, j) => { bins[j].capSec = sec; }); }
  }

  // 4. cumulative moving time at each bin boundary → time at any distance
  const cumT = [0];
  for (const bn of bins) {
    bn.scale = legScale[bn.leg];
    bn.sec = bn.capSec ?? bn.weight * flatPace * legScale[bn.leg];
    bn.paceSec = bn.sec / ((bn.endM - bn.startM) / 1000);
    bn.mode = modeFor(bn.grade, 1000 / bn.paceSec);
    cumT.push(cumT[cumT.length - 1] + bn.sec);
  }
  const bounds = [0, ...bins.map(b => b.endM)];
  const movingAt = (m) => {
    if (m <= 0) return 0;
    if (m >= L) return cumT[cumT.length - 1];
    let lo = 0, hi = bounds.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (bounds[mid] <= m) lo = mid; else hi = mid; }
    const f = (m - bounds[lo]) / (bounds[hi] - bounds[lo]);
    return cumT[lo] + f * (cumT[hi] - cumT[lo]);
  };
  const stopsBefore = (km) => aid.filter(w => w.km < km - 1e-9).reduce((t, w) => t + w.stopSec, 0);
  const elapsedAt = (km) => movingAt(km * 1000) + stopsBefore(km);

  const upDown = (km0, km1) => {
    let up = 0, down = 0;
    for (let i = indexAtKm(prof, km0) + 1; i <= indexAtKm(prof, km1); i++) {
      const d = e[i] - e[i - 1]; if (d > 0) up += d; else down -= d;
    }
    return { up, down };
  };
  const modeSecs = (km0, km1) => {
    const out = { run: 0, mixed: 0, hike: 0, down: 0, steepDown: 0 };
    for (const bn of bins) {
      const ov = Math.min(bn.endM, km1 * 1000) - Math.max(bn.startM, km0 * 1000);
      if (ov > 0) out[bn.mode] += bn.sec * ov / (bn.endM - bn.startM);
    }
    return out;
  };
  const fuel = (sec) => ({
    carbsG: sec / 3600 * o.carbsPerHour,
    fluidMl: sec / 3600 * o.fluidPerHour,
    sodiumMg: sec / 3600 * o.sodiumPerHour,
  });

  // 5. legs between aid stations
  const stations = [{ name: o.lang === 'en' ? 'Start' : 'Xuất phát', km: 0, stopSec: 0 }, ...aid,
    { name: o.lang === 'en' ? 'Finish' : 'Về đích', km: L / 1000, key: FINISH_KEY }];
  const legs = [];
  for (let k = 1; k < stations.length; k++) {
    const A = stations[k - 1], B = stations[k];
    const movingSec = movingAt(B.km * 1000) - movingAt(A.km * 1000);
    const { up, down } = upDown(A.km, B.km);
    const isFinish = k === stations.length - 1;
    legs.push({
      key: B.key || B.name, locked: !!locked[k - 1],
      from: A.name, to: B.name, startKm: A.km, endKm: B.km, distKm: B.km - A.km,
      up, down, movingSec,
      stopSec: isFinish ? 0 : B.stopSec,
      stationType: isFinish ? null : B.type,
      arriveSec: elapsedAt(B.km),
      arriveClock: fmtClock(o.startTime, elapsedAt(B.km)),
      paceSec: movingSec / (B.km - A.km),
      modeSec: modeSecs(A.km, B.km),
      fuel: fuel(movingSec),
    });
  }

  // 6. climbs and descents
  const timed = (s) => {
    const sec = movingAt(s.endKm * 1000) - movingAt(s.startKm * 1000);
    return {
      type: s.type, rank: s.rank, startKm: s.startKm, endKm: s.endKm, lengthKm: s.lengthKm,
      gain: s.gainAbs, avgGrade: s.avgGrade, sec,
      vam: s.type === 'climb' ? s.gainAbs / (sec / 3600) : null,
      paceSec: sec / s.lengthKm,
      arriveClock: fmtClock(o.startTime, elapsedAt(s.startKm)),
      mode: s.type === 'climb'
        ? modeFor(Math.abs(s.avgGrade), s.lengthKm * 1000 / sec)
        : (s.avgGrade <= MODES.steepDown ? 'steepDown' : 'down'),
      fiets: s.fiets,
    };
  };
  const climbs = analysis.climbs.slice().sort((a, b) => a.startKm - b.startKm).map(timed);
  const descents = analysis.descents.slice().sort((a, b) => a.startKm - b.startKm).map(timed);

  // 7. per-km splits
  const splits = [];
  for (let k = 0; k < Math.ceil(L / 1000); k++) {
    const a = k * 1000, b = Math.min(L, (k + 1) * 1000);
    const { up, down } = upDown(a / 1000, b / 1000);
    const sec = movingAt(b) - movingAt(a);
    splits.push({ km: k + 1, distKm: (b - a) / 1000, sec, paceSec: sec / ((b - a) / 1000), up, down, elapsedSec: elapsedAt(b / 1000) });
  }

  // 8. summary
  const movingSec = cumT[cumT.length - 1];
  const finishSec = movingSec + stopsSec;
  const kmEffort = L / 1000 + analysis.ascent / 100;
  const half = movingAt(L / 2);
  const modeTotal = modeSecs(0, L / 1000);
  const summary = {
    finishSec, movingSec, stopsSec, aidCount: aid.length,
    totalWeight, lockedSec, lockedW,
    cappedSec: bins.reduce((t, b) => t + (b.capSec || 0), 0), cappedW: bins.reduce((t, b) => t + (b.capSec ? b.weight : 0), 0),
    stopShare: stopsSec / finishSec,
    limitMarginSec: o.timeLimitSec ? o.timeLimitSec - finishSec : null,
    finishClock: fmtClock(o.startTime, finishSec),
    flatPaceSec: flatPace,
    avgPaceSec: movingSec / (L / 1000),
    kmEffort, effortPaceSec: movingSec / kmEffort,
    firstHalfSec: half, secondHalfSec: movingSec - half,
    modeShare: Object.fromEntries(Object.entries(modeTotal).map(([k, v]) => [k, v / movingSec])),
    fuel: fuel(finishSec),
  };

  // km reached after `sec` of elapsed race time (inverse of elapsedAt; stops hold the position)
  const kmAtElapsed = (sec) => {
    if (sec <= 0) return 0;
    if (sec >= finishSec) return L / 1000;
    let lo = 0, hi = L / 1000;
    for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; if (elapsedAt(mid) < sec) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };

  const plan = { options: o, summary, legs, climbs, descents, splits, bins, aid, elapsedAt, movingAt, kmAtElapsed };

  // daylight: sunrise/sunset at the start, and where the plan runs in the dark
  if (/^\d{4}-\d{2}-\d{2}$/.test(o.date || '')) {
    const utcOffset = Number.isFinite(+o.utcOffset) && o.utcOffset !== null && o.utcOffset !== '' ? +o.utcOffset : guessUtcOffset(prof.lon[0]);
    const sun = sunTimes(prof.lat[0], prof.lon[0], o.date, utcOffset);
    plan.daylight = { utcOffset, sun, dark: darkSections(plan, sun),
      clocks: Object.fromEntries(Object.entries(sun).map(([k, v]) => [k, fmtMinutes(v)])) };
  }
  // physiology: intensity and HR of every section, zones, energy; and the finish your fitness supports
  if (runner) {
    plan.physio = physiologyForPlan(plan, runner);
    plan.physio.capBpm = capBpm; plan.physio.capOk = capOk;
    plan.physio.cappedKm = bins.filter(b => b.capSec).reduce((t, b) => t + (b.endM - b.startM) / 1000, 0);
    if (runner.hasFitness && o.predict && !o._inner) plan.physio.predictedSec = predictFinish(analysis, o);
  }
  // weather per station (fetched separately by fetchLegWeather and passed in as options.weather)
  if (Array.isArray(o.weather) && o.weather.length) {
    const byKey = Object.fromEntries(o.weather.map(w => [w.key, w]));
    legs.forEach(l => { l.weather = byKey[l.key] || null; });
    plan.weather = { points: o.weather, summary: weatherSummary(o.weather) };
  }
  if (!o._inner) plan.advice = adviseRace(analysis, plan);
  return plan;
}

/**
 * Finish time your fitness supports: the target T at which the plan's average intensity equals what
 * runners hold for a race of length T (physiology.sustainableIntensity). Same course model, no locks / cap.
 */
export function predictFinish(analysis, options) {
  const base = { ...options, targetSec: null, flatPaceSec: null, legTimes: {}, hrCap: null, weather: null, date: null, _inner: true };
  const shift = options.holdShift || 0;   // ± what runners hold, for an uncertainty range
  const gap = (T) => {
    const p = planRace(analysis, { ...base, targetSec: T });
    if (!p.physio || !Number.isFinite(p.physio.meanIntensity)) throw new Error('no fitness');
    return p.physio.meanIntensity - (sustainableIntensity(T / 60) + shift);
  };
  let lo = 1800, hi = 96 * 3600;
  try { if (gap(lo) < 0) return null; if (gap(hi) > 0) return null; } catch { return null; }   // outside 0.5–96 h: no answer
  for (let k = 0; k < 13; k++) {   // 96 h / 0.5 h range → ±0.1 % after 13 halvings
    const mid = Math.sqrt(lo * hi);
    let g; try { g = gap(mid); } catch { lo = mid; continue; }
    if (g > 0) lo = mid; else hi = mid;
  }
  return Math.round(Math.sqrt(lo * hi));
}

// ------------------------------------------------------------- race day
/**
 * Race-day check-in: you reached station `key` at `actualElapsedSec` after the start.
 * Compares with the plan (ahead/behind) and re-projects the remaining stations and
 * the finish by scaling the remaining moving time with your moving-time ratio so far
 * (planned stops are kept). Like the ahead/behind and ETA fields on a COROS watch.
 */
export function projectFromCheckpoint(plan, key, actualElapsedSec) {
  const legs = plan.legs, k = legs.findIndex(l => l.key === key);
  if (k < 0) throw new Error('Unknown station: ' + key);
  const start = plan.options.startTime;
  const plannedSec = legs[k].arriveSec;
  const stopsBefore = legs.slice(0, k).reduce((t, l) => t + l.stopSec, 0);
  const ratio = Math.max(0.3, (actualElapsedSec - stopsBefore) / Math.max(1, plannedSec - stopsBefore));
  const rows = [];
  let t = actualElapsedSec;
  legs.forEach((l, j) => {
    if (j < k) return;
    if (j > k) t += legs[j - 1].stopSec + l.movingSec * ratio;
    rows.push({
      key: l.key, name: l.to, km: l.endKm, plannedSec: l.arriveSec, plannedClock: l.arriveClock,
      projectedSec: t, projectedClock: fmtClock(start, t), deltaSec: t - l.arriveSec,
    });
  });
  const fin = rows[rows.length - 1];
  return {
    key, name: legs[k].to, deltaSec: actualElapsedSec - plannedSec, ratio,
    rows, finishSec: fin.projectedSec, finishClock: fin.projectedClock,
    limitMarginSec: plan.options.timeLimitSec ? plan.options.timeLimitSec - fin.projectedSec : null,
  };
}

/** "HH:MM" clock on race day → seconds after the start (wraps past midnight). */
export function elapsedFromClock(startTime, hhmm) {
  const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  if (!/^\d{1,2}:\d{2}$/.test(String(hhmm || '').trim())) return NaN;
  let d = toMin(hhmm.trim()) - toMin(startTime || '00:00');
  if (d < 0) d += 1440;
  return d * 60;
}

// ------------------------------------------------------------------ advice
const T = {
  vi: {
    modes: { run: 'chạy', mixed: 'chạy xen đi bộ', hike: 'đi bộ dốc (power-hike)', down: 'chạy xuống', steepDown: 'xuống dốc có kiểm soát' },
    overview: (p) => `Về đích ${p.finish} (${p.clock}) cần tốc độ quy đổi đường bằng ${p.flat}/km. Tốc độ di chuyển trung bình ${p.avg}/km, tương đương ${p.eff}/km-effort trên ${p.ke} km-effort. Thời gian dừng tại ${p.aid} trạm tiếp tế: ${p.stops}.`,
    feasFast: (p) => `Mục tiêu rất tham vọng: tốc độ đường bằng ${p} chỉ phù hợp với vận động viên rất mạnh. Hãy cân nhắc một mục tiêu dự phòng.`,
    feasSlow: (p) => `Tốc độ đường bằng ${p} gần với đi bộ. Hãy kiểm tra giờ cut-off của từng trạm và chừa khoảng an toàn.`,
    start: (p) => `Xuất phát chậm: ${p.km} km đầu đến ${p.cp} lúc ${p.clock}. Đến sớm hơn kế hoạch quá 5 phút là dấu hiệu chạy quá nhanh.`,
    climb: (p) => `Dốc ${p.label} km ${p.a}–${p.b} (+${p.gain} m, TB ${p.grade}%): ${p.mode}, khoảng ${p.time}, tốc độ leo khoảng ${p.vam} m/h, bắt đầu lúc ${p.clock}.${p.poles ? ' Nên dùng gậy.' : ''} Giữ nhịp thở đều, đừng đuổi theo người khác.`,
    descent: (p) => `Đổ dốc lớn nhất km ${p.a}–${p.b} (−${p.gain} m, TB ${p.grade}%): ${p.mode}, bước ngắn, thả lỏng${p.late ? '. Đây là đoạn về đích, chân đã mỏi: tập trung vào bước chân để tránh ngã.' : ' để giữ đùi cho phần sau.'}`,
    gap: (p) => `Đoạn dài nhất giữa hai trạm: ${p.from} → ${p.to}, ${p.dist} km, +${p.up} m, khoảng ${p.time}. Mang đủ ít nhất ${p.fluid} ml nước và ${p.carbs} g carb.`,
    backHeavy: (p) => `Nửa sau nặng hơn: ${p}% tổng độ cao leo nằm sau nửa đường. Tiết kiệm sức ở nửa đầu.`,
    frontHeavy: (p) => `Nửa đầu nặng hơn: ${p}% tổng độ cao leo nằm trong nửa đầu. Đừng hoảng nếu bị chậm so với tốc độ trung bình ở đầu đường.`,
    hikeShare: (p) => `Khoảng ${p.hike}% thời gian là đi bộ dốc${p.mixed ? ` và ${p.mixed}% chạy xen đi bộ` : ''}. Luyện power-hike trong các buổi tập dài.`,
    fuel: (p) => `Dinh dưỡng cả cuộc đua (hướng dẫn chung): khoảng ${p.carbs} g carb (${p.cph} g/h), ${p.fluid} l nước (${p.fph} ml/h), ${p.na} mg natri (≈ ${p.naL} mg/l; khuyến nghị > 575 mg/l). Nhiều người thực tế chỉ ăn được 20–60 g carb/h: tập ăn uống trong các buổi chạy dài trước khi đặt mục tiêu ${p.cph} g/h. Tăng lượng nước nếu trời nóng.`,
    stops: (p) => `Thời gian dừng ở ${p.n} trạm: ${p.total} (${p.pct}% tổng thời gian, kiểu "${p.style}"). Mỗi phút dừng thêm ở mỗi trạm là +${p.n} phút về đích. Nghĩ trước việc cần làm khi còn 10–20 phút nữa tới trạm, và ăn trong lúc đi bộ rời trạm.`,
    limit: (p) => `Giới hạn thời gian ${p.limit}: kế hoạch về đích sớm hơn ${p.margin}.`,
    limitTight: (p) => `Cảnh báo: kế hoạch chỉ sớm hơn giới hạn ${p.limit} là ${p.margin}. Hãy rút ngắn thời gian dừng và kiểm tra cut-off từng trạm.`,
    limitOver: (p) => `Kế hoạch vượt giới hạn thời gian ${p.limit} khoảng ${p.margin}: mục tiêu này không đủ để hoàn thành.`,
    headlamp: (p) => `Cần đèn đầu ${p.where}: trời sáng đủ lúc ${p.dawn} (mặt trời mọc ${p.sunrise}), tối lúc ${p.dusk} (lặn ${p.sunset}). Mang đèn dự phòng.`,
    headlampNone: (p) => `Cả kế hoạch nằm trong giờ có ánh sáng (${p.dawn}–${p.dusk}), nhưng vẫn mang đèn bắt buộc theo luật đua.`,
    heat: (p) => `Nóng nhất khoảng ${p.temp}°C cảm nhận tại ${p.at} (${p.clock}): uống thêm, tăng natri và làm mát ở trạm.`,
    cold: (p) => `Lạnh nhất khoảng ${p.temp}°C tại ${p.at} (${p.clock}): mặc lớp giữ ấm khi xuất phát, cởi dần khi nóng người.`,
    rain: (p) => `Khả năng mưa ${p.prob}% tại ${p.at} (${p.clock}): mang áo mưa, đường mòn sẽ trơn hơn ở các đoạn xuống dốc.`,
    weatherSrc: (p) => p.kind === 'forecast' ? 'Thời tiết: dự báo Open-Meteo.' : p.kind === 'recorded' ? 'Thời tiết: số liệu đã ghi nhận ngày ' + p.date + '.' : 'Thời tiết: cùng ngày năm trước (' + p.date + '), chỉ để tham khảo.',
    fitness: (p) => `Theo thể lực (VO2max ~${p.vo2} ml/kg/phút, ${p.src}): mục tiêu ${p.target} cần cường độ trung bình ~${p.need}% dự trữ nhịp tim, trong khi người chạy ${p.target} thường giữ được ~${p.hold}%. Ước tính thời gian phù hợp thể lực: ${p.pred}${p.verdict}.`,
    fitHard: ' → mục tiêu hiện tại khá tham vọng',
    fitEasy: ' → bạn có thể đặt mục tiêu nhanh hơn',
    fitOk: ' → mục tiêu sát với thể lực',
    src: { given: 'bạn nhập', trail: 'từ thành tích trail', race: 'từ thành tích gần đây', hr: 'ước từ HR max/HR nghỉ, kém chính xác' },
    hrCap: (p) => `Giới hạn nhịp tim ${p.cap} bpm (${p.zone}): ${p.km} km có HR dự kiến vượt mức này đã được làm chậm lại (chủ yếu các dốc) và bù lại ở đoạn dễ. Trên dốc, khi HR chạm ${p.cap}: đi bộ chậm lại, bước ngắn.`,
    hrCapNone: (p) => `Giới hạn nhịp tim ${p.cap} bpm (${p.zone}): kế hoạch không có đoạn nào vượt mức này.`,
    hrCapOver: (p) => `Không thể giữ HR ≤ ${p.cap} bpm mà vẫn về đích ${p.target}: kế hoạch đang bỏ qua giới hạn. Hãy nới giới hạn hoặc đặt mục tiêu chậm hơn (thể lực ước tính ${p.pred}).`,
    hrPlan: (p) => `Nhịp tim dự kiến trung bình ~${p.avg} bpm; Z1–2: ${p.easy}%, Z3: ${p.z3}%, Z4–5: ${p.hard}% thời gian. Dốc nặng nhất (#${p.rank}, km ${p.km}) ~${p.climbAvg} bpm, cao nhất ~${p.climbMax}.`,
    hrDrift: () => `HR tăng dần dù giữ nguyên tốc độ (cardiac drift, nhất là khi nóng hoặc thiếu nước), còn ở cuối cuộc đua mệt có thể làm HR thấp bất thường. Dùng HR để kìm sức ở nửa đầu, nửa sau dựa nhiều hơn vào cảm giác (RPE).`,
    energy: (p) => `Năng lượng: khoảng ${p.kcal} kcal cả cuộc đua (~${p.perH} kcal/giờ, gồm balo ${p.pack} kg). ${p.carbs} g carb/giờ chỉ bù ~${p.share}%; phần còn lại lấy từ mỡ và glycogen dự trữ, nên đừng bỏ bữa nào.`,
    long: () => `Với cự ly trên 50 km, kế hoạch kém chính xác hơn: coi mỗi trạm là một mốc kiểm tra và dùng mục "Ngày đua" để tính lại giờ dự kiến từ thời gian thực tế.`,
    even: () => `Giữ nỗ lực đều thay vì tốc độ đều: chậm trên dốc, không tăng tốc đột ngột. Ở UTMB, phân phối tốc độ đều đi kèm thời gian về đích tốt hơn.`,
    downhill: () => `Kỹ năng xuống dốc quyết định thành tích: người về đích nhanh hơn chạy xuống dốc nhanh hơn một cách tương đối, còn lên dốc thì chậm hơn. Hãy tập xuống dốc trên địa hình giống đường đua.`,
    fatigue: (p) => `Kế hoạch đã tính mức hao hụt sức ${p.pct}%: nửa sau mất ${p.second}, so với ${p.first} ở nửa đầu.`,
  },
  en: {
    modes: { run: 'run', mixed: 'run/walk', hike: 'power-hike', down: 'run down', steepDown: 'controlled descent' },
    overview: (p) => `Finishing in ${p.finish} (${p.clock}) needs a flat-equivalent pace of ${p.flat}/km. Average moving pace is ${p.avg}/km, or ${p.eff}/km-effort over ${p.ke} km-effort. Stops at ${p.aid} aid stations: ${p.stops}.`,
    feasFast: (p) => `Very ambitious: a flat-equivalent pace of ${p} is elite territory. Consider a backup target.`,
    feasSlow: (p) => `A flat-equivalent pace of ${p} is close to walking. Check each station's cut-off and keep a safety margin.`,
    start: (p) => `Start easy: the first ${p.km} km to ${p.cp} should take you to ${p.clock}. Arriving more than 5 min early means you are going too fast.`,
    climb: (p) => `Climb ${p.label} km ${p.a}–${p.b} (+${p.gain} m, avg ${p.grade}%): ${p.mode}, about ${p.time}, ~${p.vam} m/h, starting around ${p.clock}.${p.poles ? ' Use poles.' : ''} Keep breathing steady and don't chase others.`,
    descent: (p) => `Biggest descent km ${p.a}–${p.b} (−${p.gain} m, avg ${p.grade}%): ${p.mode}, short steps, relaxed${p.late ? '. It leads to the finish on tired legs: watch your footing to avoid falls.' : ', to save your quads for later.'}`,
    gap: (p) => `Longest stretch between aid stations: ${p.from} → ${p.to}, ${p.dist} km, +${p.up} m, about ${p.time}. Carry at least ${p.fluid} ml of fluid and ${p.carbs} g of carbs.`,
    backHeavy: (p) => `Back-loaded course: ${p}% of the climbing comes after halfway. Save energy in the first half.`,
    frontHeavy: (p) => `Front-loaded course: ${p}% of the climbing is in the first half. Don't panic if you are slower than average early on.`,
    hikeShare: (p) => `About ${p.hike}% of your time is power-hiking${p.mixed ? ` and ${p.mixed}% run/walk` : ''}. Practise power-hiking on long training runs.`,
    fuel: (p) => `Race nutrition (general guidance): about ${p.carbs} g carbs (${p.cph} g/h), ${p.fluid} l fluid (${p.fph} ml/h), ${p.na} mg sodium (≈ ${p.naL} mg/l; guidance is > 575 mg/l). Many runners only manage 20–60 g carbs/h in races: train your gut on long runs before aiming for ${p.cph} g/h. Drink more in the heat.`,
    stops: (p) => `Stops at ${p.n} aid stations: ${p.total} (${p.pct}% of your time, "${p.style}" style). Every extra minute per station adds ${p.n} min to your finish. Plan your tasks 10–20 min before each station, and eat while walking out.`,
    limit: (p) => `Time limit ${p.limit}: the plan finishes ${p.margin} inside it.`,
    limitTight: (p) => `Warning: the plan is only ${p.margin} inside the ${p.limit} limit. Shorten your stops and check each station's cut-off.`,
    limitOver: (p) => `The plan exceeds the ${p.limit} time limit by about ${p.margin}: this target is not enough to finish.`,
    headlamp: (p) => `You need a headlamp ${p.where}: light enough at ${p.dawn} (sunrise ${p.sunrise}), dark from ${p.dusk} (sunset ${p.sunset}). Carry spare batteries.`,
    headlampNone: (p) => `The whole plan is in daylight (${p.dawn}–${p.dusk}), but carry any mandatory lamp.`,
    heat: (p) => `Hottest around ${p.temp}°C feels-like at ${p.at} (${p.clock}): drink more, add sodium and cool down at aid stations.`,
    cold: (p) => `Coldest around ${p.temp}°C at ${p.at} (${p.clock}): start with a warm layer and shed it as you warm up.`,
    rain: (p) => `${p.prob}% chance of rain at ${p.at} (${p.clock}): carry a jacket; descents will be slippery.`,
    weatherSrc: (p) => p.kind === 'forecast' ? 'Weather: Open-Meteo forecast.' : p.kind === 'recorded' ? 'Weather: recorded on ' + p.date + '.' : 'Weather: same date last year (' + p.date + '), as a guide only.',
    fitness: (p) => `From your fitness (VO2max ~${p.vo2} ml/kg/min, ${p.src}): a ${p.target} finish needs an average ~${p.need}% of heart-rate reserve, while runners racing ${p.target} typically hold ~${p.hold}%. Finish time your fitness supports: ${p.pred}${p.verdict}.`,
    fitHard: ' → the target is ambitious',
    fitEasy: ' → you could aim faster',
    fitOk: ' → the target matches your fitness',
    src: { given: 'your input', trail: 'from your trail race', race: 'from your recent race', hr: 'estimated from max/resting HR, rough' },
    hrCap: (p) => `Heart-rate cap ${p.cap} bpm (${p.zone}): ${p.km} km where the estimated HR would pass it are slowed (mostly climbs) and the time is made up on easier ground. On climbs, when HR reaches ${p.cap}: hike slower, shorter steps.`,
    hrCapNone: (p) => `Heart-rate cap ${p.cap} bpm (${p.zone}): no part of the plan goes above it.`,
    hrCapOver: (p) => `You can't stay at or under ${p.cap} bpm and still finish in ${p.target}, so the plan ignores the cap. Raise the cap or set a slower target (your fitness suggests ${p.pred}).`,
    hrPlan: (p) => `Estimated average HR ~${p.avg} bpm; Z1–2: ${p.easy}%, Z3: ${p.z3}%, Z4–5: ${p.hard}% of the time. Hardest climb (#${p.rank}, km ${p.km}) ~${p.climbAvg} bpm, peak ~${p.climbMax}.`,
    hrDrift: () => `HR creeps up at the same pace (cardiac drift, worse in heat or when dehydrated), and late in an ultra fatigue can hold HR unusually low. Use HR to hold back in the first half; later rely more on perceived effort.`,
    energy: (p) => `Energy: about ${p.kcal} kcal for the race (~${p.perH} kcal/h, including a ${p.pack} kg pack). ${p.carbs} g carbs/h covers only ~${p.share}%; the rest comes from fat and stored glycogen, so don't skip feeds.`,
    long: () => `Beyond 50 km plans get less precise: treat each aid station as a checkpoint and use "Race day" to re-project your ETAs from your actual times.`,
    even: () => `Keep effort even rather than pace: slow down on climbs and avoid surges. At UTMB, even pacing goes with faster finishing times.`,
    downhill: () => `Descending skill matters: faster finishers run downhill relatively faster and uphill relatively slower. Practise descents on race-like terrain.`,
    fatigue: (p) => `The plan includes ${p.pct}% fatigue drift: the second half takes ${p.second} vs ${p.first} for the first.`,
  },
};

/**
 * Rule-based recommendations for a plan.
 * @returns {{kind:string, priority:number, text:string}[]} sorted by priority (1 = most important)
 */
export function adviseRace(analysis, plan) {
  const o = plan.options, L = T[o.lang] || T.vi, s = plan.summary, out = [];
  const add = (kind, priority, text) => out.push({ kind, priority, text });
  const f1 = (v) => v.toFixed(1), f0 = (v) => Math.round(v).toLocaleString(o.lang === 'en' ? 'en-US' : 'vi-VN');

  add('overview', 1, L.overview({
    finish: fmtDuration(s.finishSec), clock: fmtClock(o.startTime, s.finishSec), flat: fmtPace(s.flatPaceSec),
    avg: fmtPace(s.avgPaceSec), eff: fmtPace(s.effortPaceSec), ke: f1(s.kmEffort), aid: s.aidCount, stops: fmtDuration(s.stopsSec),
  }));
  if (s.flatPaceSec < 240) add('feasibility', 1, L.feasFast(fmtPace(s.flatPaceSec)));
  if (s.flatPaceSec > 660) add('feasibility', 1, L.feasSlow(fmtPace(s.flatPaceSec)));

  // opening leg
  const first = plan.legs[0];
  if (first && plan.legs.length > 1) add('pacing', 2, L.start({ km: f1(first.distKm), cp: first.to, clock: first.arriveClock }));

  // the two hardest climbs (by FIETS)
  plan.climbs.slice().sort((a, b) => b.fiets - a.fiets).slice(0, 2).forEach((c) => {
    add('climb', 2, L.climb({
      label: `#${c.rank}`, a: f1(c.startKm), b: f1(c.endKm), gain: Math.round(c.gain), grade: f1(Math.abs(c.avgGrade)),
      mode: L.modes[c.mode], time: fmtDuration(c.sec), vam: Math.round(c.vam), clock: c.arriveClock,
      poles: c.mode === 'hike' && c.gain >= 200,
    }));
  });

  // biggest descent
  const prof0 = analysis.profile;
  const d = plan.descents.slice().sort((a, b) => b.gain - a.gain)[0];
  if (d) add('descent', 3, L.descent({ a: f1(d.startKm), b: f1(d.endKm), gain: Math.round(d.gain), grade: f1(Math.abs(d.avgGrade)), mode: L.modes[d.mode], late: d.startKm > 0.8 * prof0.total / 1000 }));

  // longest unsupported stretch
  if (plan.legs.length > 1) {
    const g = plan.legs.slice().sort((a, b) => b.movingSec - a.movingSec)[0];
    add('logistics', 2, L.gap({
      from: g.from, to: g.to, dist: f1(g.distKm), up: Math.round(g.up), time: fmtDuration(g.movingSec),
      fluid: Math.ceil(g.fuel.fluidMl / 50) * 50, carbs: Math.ceil(g.fuel.carbsG / 5) * 5,
    }));
  }

  // where is the climbing?
  let upFirst = 0, upTotal = 0;
  const prof = analysis.profile, e = prof.eleSmooth, mid = prof.total / 2;
  for (let i = 1; i < e.length; i++) { const dd = e[i] - e[i - 1]; if (dd > 0) { upTotal += dd; if (prof.dist[i] <= mid) upFirst += dd; } }
  const backPct = Math.round((1 - upFirst / upTotal) * 100);
  if (backPct >= 55) add('course', 3, L.backHeavy(backPct));
  else if (backPct <= 45) add('course', 3, L.frontHeavy(100 - backPct));

  const hike = Math.round(s.modeShare.hike * 100), mixed = Math.round(s.modeShare.mixed * 100);
  if (hike + mixed >= 15) add('training', 4, L.hikeShare({ hike, mixed }));

  if (o.fatigue > 0) {
    add('pacing', 4, L.fatigue({ pct: Math.round(o.fatigue * 100), first: fmtDuration(s.firstHalfSec), second: fmtDuration(s.secondHalfSec) }));
  }

  add('nutrition', 3, L.fuel({
    carbs: f0(s.fuel.carbsG), cph: o.carbsPerHour, fluid: (s.fuel.fluidMl / 1000).toFixed(1), fph: o.fluidPerHour, na: f0(s.fuel.sodiumMg),
    naL: o.fluidPerHour > 0 ? f0(o.sodiumPerHour / o.fluidPerHour * 1000) : '–',
  }));

  // aid-station time budget
  if (s.aidCount > 0) {
    const style = { vi: { racer: 'thi đấu', typical: 'phổ biến', relaxed: 'thong thả' }, en: { racer: 'racer', typical: 'typical', relaxed: 'relaxed' } }[o.lang === 'en' ? 'en' : 'vi'];
    add('logistics', 3, L.stops({
      n: s.aidCount, total: fmtDuration(s.stopsSec), pct: (s.stopShare * 100).toFixed(1),
      style: o.stopSec != null ? `${Math.round(o.stopSec / 60)} min` : style[o.stopProfile] || o.stopProfile,
    }));
  }

  // time limit
  if (s.limitMarginSec != null) {
    const p = { limit: fmtDuration(o.timeLimitSec), margin: fmtDuration(Math.abs(s.limitMarginSec)) };
    if (s.limitMarginSec < 0) add('feasibility', 1, L.limitOver(p));
    else if (s.limitMarginSec < Math.max(1800, 0.05 * o.timeLimitSec)) add('feasibility', 1, L.limitTight(p));
    else add('overview', 2, L.limit(p));
  }

  add('pacing', 3, L.even());

  // daylight
  if (plan.daylight) {
    const c = plan.daylight.clocks, dark = plan.daylight.dark;
    if (dark.length) {
      const where = dark.map(d => `km ${d.fromKm.toFixed(1)}–${d.toKm.toFixed(1)} (${d.fromClock}–${d.toClock})`).join(', ');
      add('logistics', 2, L.headlamp({ where, dawn: c.dawn, sunrise: c.sunrise, dusk: c.dusk, sunset: c.sunset }));
    } else add('logistics', 4, L.headlampNone({ dawn: c.dawn, dusk: c.dusk }));
  }
  // weather
  if (plan.weather && plan.weather.summary) {
    const ws = plan.weather.summary, clockOf = (w) => (w.key === '__start' ? o.startTime : (plan.legs.find(l => l.key === w.key) || {}).arriveClock);
    if (ws.hottest && ws.hottest.apparentC >= 26) add('nutrition', 2, L.heat({ temp: Math.round(ws.hottest.apparentC), at: ws.hottest.name, clock: clockOf(ws.hottest) }));
    if (ws.coldest && ws.coldest.tempC <= 10) add('logistics', 3, L.cold({ temp: Math.round(ws.coldest.tempC), at: ws.coldest.name, clock: clockOf(ws.coldest) }));
    if (ws.wettest && ws.wettest.precipProb >= 40) add('logistics', 2, L.rain({ prob: Math.round(ws.wettest.precipProb), at: ws.wettest.name, clock: clockOf(ws.wettest) }));
    if (o.weatherMeta) add('course', 5, L.weatherSrc(o.weatherMeta));
  }
  const ph = plan.physio;
  if (ph) {
    const r = ph.runner, target = fmtDuration(s.finishSec);
    if (r.hasFitness && ph.meanIntensity) {
      const pred = ph.predictedSec ? fmtDuration(ph.predictedSec) : '?';
      const d = ph.predictedSec ? (s.finishSec - ph.predictedSec) / ph.predictedSec : 0;
      add('feasibility', 1, L.fitness({
        vo2: Math.round(r.vo2max), src: L.src[r.vo2Source], target, need: Math.round(ph.meanIntensity * 100), hold: Math.round(ph.sustainable * 100),
        pred, verdict: !ph.predictedSec ? '' : d < -0.05 ? L.fitHard : d > 0.08 ? L.fitEasy : L.fitOk,
      }));
    }
    if (ph.capBpm) {
      const zn = ph.zones ? ph.zones.find(z => ph.capBpm <= z.hi) : null, zone = zn ? 'Z' + zn.z : '';
      if (ph.capOk === false) add('feasibility', 1, L.hrCapOver({ cap: ph.capBpm, target, pred: ph.predictedSec ? fmtDuration(ph.predictedSec) : '?' }));
      else if (ph.cappedKm > 0.05) add('pacing', 1, L.hrCap({ cap: ph.capBpm, zone, km: f1(ph.cappedKm) }));
      else add('pacing', 3, L.hrCapNone({ cap: ph.capBpm, zone }));
    }
    if (ph.zones) {
      const sh = (a, b) => Math.round(ph.zones.slice(a, b).reduce((t, z) => t + z.share, 0) * 100);
      const hard = plan.climbs.filter(c => c.hr).sort((a, b) => b.gain * b.gain / b.lengthKm - a.gain * a.gain / a.lengthKm)[0];
      if (hard) add('pacing', 2, L.hrPlan({ avg: ph.hrAvg, easy: sh(0, 2), z3: sh(2, 3), hard: sh(3, 5), rank: hard.rank, km: `${f1(hard.startKm)}–${f1(hard.endKm)}`, climbAvg: hard.hr.avg, climbMax: hard.hr.max }));
      add('pacing', 4, L.hrDrift());
    }
    if (ph.kcal) add('nutrition', 3, L.energy({ kcal: f0(ph.kcal), perH: f0(ph.kcalPerHour), pack: r.packKg, carbs: o.carbsPerHour, share: Math.round(ph.carbKcalShare * 100) }));
  }
  if (prof.total > 50000) add('pacing', 4, L.long());
  if (plan.descents.length) add('training', 4, L.downhill());

  return out.sort((a, b) => a.priority - b.priority);
}

// trail reference results are calibrated with this model (see reference.js)
registerReferenceDeps({ analyze: analyzeCourse, predictFinish });
