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
  stopSec: 120,           // time spent at each aid station
  fatigue: 0.10,          // +10 % slower at the finish than at the start
  technicality: 'mixed',
  binM: 100,
  carbsPerHour: 60,       // g
  fluidPerHour: 500,      // ml
  sodiumPerHour: 400,     // mg
  lang: 'vi',
});

/** Movement modes by grade (%) — thresholds used for advice and time shares. */
export const MODES = Object.freeze({
  hike: 12,        // ≥ 12 %: power-hike
  mixed: 6,        // 6–12 %: run/walk
  steepDown: -12,  // ≤ −12 %: controlled descent
});

export function modeForGrade(g) {
  if (g >= MODES.hike) return 'hike';
  if (g >= MODES.mixed) return 'mixed';
  if (g <= MODES.steepDown) return 'steepDown';
  if (g < -2) return 'down';
  return 'run';
}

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
  const floor = TECHNICALITY[o.technicality] ?? TECHNICALITY.mixed;

  // 1. bins with their weight (time per second of flat pace)
  const w = Math.max(1, Math.round(o.binM / prof.step));
  const bins = [];
  let totalWeight = 0;
  for (let a = 0; a < n - 1; a += w) {
    const b = Math.min(n - 1, a + w);
    const len = dist[b] - dist[a];
    if (len <= 0) continue;
    const grade = (e[b] - e[a]) / len * 100;
    const factor = gradeFactor(grade, floor);
    const fat = 1 + o.fatigue * ((dist[a] + dist[b]) / 2) / L;
    const weight = len / 1000 * factor * fat;
    bins.push({ i0: a, i1: b, startM: dist[a], endM: dist[b], grade, factor, fat, weight, mode: modeForGrade(grade) });
    totalWeight += weight;
  }

  // 2. aid stations = checkpoints strictly inside the course
  const aid = (analysis.waypoints || []).filter(w => w.km > 0.2 && w.km < L / 1000 - 0.2);
  const stopsSec = aid.length * o.stopSec;

  // 3. solve for the flat-equivalent pace
  let flatPace;
  if (o.targetSec) {
    const moving = o.targetSec - stopsSec;
    if (moving <= 0) throw new Error('Target is shorter than the aid-station stops');
    flatPace = moving / totalWeight;
  } else if (o.flatPaceSec) {
    flatPace = o.flatPaceSec;
  } else throw new Error('Give targetSec or flatPaceSec');

  // 4. cumulative moving time at each bin boundary → time at any distance
  const cumT = [0];
  for (const bn of bins) {
    bn.sec = bn.weight * flatPace;
    bn.paceSec = bn.sec / ((bn.endM - bn.startM) / 1000);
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
  const stopsBefore = (km) => aid.filter(w => w.km < km - 1e-9).length * o.stopSec;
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
  const stations = [{ name: o.lang === 'en' ? 'Start' : 'Xuất phát', km: 0 }, ...aid,
    { name: o.lang === 'en' ? 'Finish' : 'Về đích', km: L / 1000 }];
  const legs = [];
  for (let k = 1; k < stations.length; k++) {
    const A = stations[k - 1], B = stations[k];
    const movingSec = movingAt(B.km * 1000) - movingAt(A.km * 1000);
    const { up, down } = upDown(A.km, B.km);
    const isFinish = k === stations.length - 1;
    legs.push({
      from: A.name, to: B.name, startKm: A.km, endKm: B.km, distKm: B.km - A.km,
      up, down, movingSec,
      stopSec: isFinish ? 0 : o.stopSec,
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
        ? (Math.abs(s.avgGrade) >= MODES.hike ? 'hike' : Math.abs(s.avgGrade) >= MODES.mixed ? 'mixed' : 'run')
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
    finishClock: fmtClock(o.startTime, finishSec),
    flatPaceSec: flatPace,
    avgPaceSec: movingSec / (L / 1000),
    kmEffort, effortPaceSec: movingSec / kmEffort,
    firstHalfSec: half, secondHalfSec: movingSec - half,
    modeShare: Object.fromEntries(Object.entries(modeTotal).map(([k, v]) => [k, v / movingSec])),
    fuel: fuel(finishSec),
  };

  const plan = { options: o, summary, legs, climbs, descents, splits, bins, aid, elapsedAt, movingAt };
  plan.advice = adviseRace(analysis, plan);
  return plan;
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
    hikeShare: (p) => `Khoảng ${p.hike}% thời gian là đi bộ dốc và ${p.mixed}% chạy xen đi bộ. Luyện power-hike trong các buổi tập dài.`,
    fuel: (p) => `Dinh dưỡng cả cuộc đua (hướng dẫn chung): khoảng ${p.carbs} g carb (${p.cph} g/h), ${p.fluid} l nước (${p.fph} ml/h), ${p.na} mg natri. Tăng lượng nước nếu trời nóng.`,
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
    hikeShare: (p) => `About ${p.hike}% of your time is power-hiking and ${p.mixed}% run/walk. Practise power-hiking on long training runs.`,
    fuel: (p) => `Race nutrition (general guidance): about ${p.carbs} g carbs (${p.cph} g/h), ${p.fluid} l fluid (${p.fph} ml/h), ${p.na} mg sodium. Drink more in the heat.`,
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
  }));

  return out.sort((a, b) => a.priority - b.priority);
}
