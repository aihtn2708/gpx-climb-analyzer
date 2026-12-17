/**
 * Runner physiology: from a runner profile (weight, pack, age, resting / max HR, VO2max or a recent race)
 * to the intensity of every part of a race plan, an estimated heart rate, HR zones, energy use,
 * a fitness-based finish estimate and an optional HR cap for climbs.
 *
 * Model (all per kg of body mass):
 *   VO2 (ml/kg/min) = 3.5 + C · v · load · econ(t) / 20.1     v in m/min, load = (body + pack) / body, 20.1 J per ml O2
 *   C               = max(Minetti 2002 cost, descent floor) · terrain      (J/kg/m)
 *                     descent floor: braking on technical descents costs more than smooth downhill running
 *                     terrain: rough trail costs more than a treadmill (smooth 1.00, mixed 1.08, technical 1.15)
 *   econ(t)         = running economy worsens ~6 % over the first 2 h (Zanini et al. 2025), then flat
 *   intensity       = (VO2 − 3.5) / (VO2max − 3.5)            fraction of VO2 reserve (%VO2R)
 *   HR              = HRrest + (intensity + drift) · (HRmax − HRrest)     %HRR ≈ %VO2R (Swain & Leutholtz 1997)
 *   drift           = up to +5 % HRR over the first 2 h (cardiovascular drift)
 *   sustainable(t)  = average %HRR that runners hold for a race of t minutes (field data, log-interpolated)
 *
 * Pure: no DOM, no network.
 */
import { minettiCost } from './strategy.js';
import { vo2FromReference, VO2_LIMITS } from './reference.js';

/** analyze + predictFinish, registered by strategy.js (needed to calibrate trail results; avoids an import cycle). */
let REF_DEPS = null;
export const registerReferenceDeps = (deps) => { REF_DEPS = deps; };

export const RUNNER_DEFAULTS = Object.freeze({
  weightKg: null,   // body mass
  packKg: 2,        // vest + water + kit
  age: null,        // → HRmax (Tanaka; Gulati for women) when HRmax is not given
  sex: null,        // 'f' | 'm' | null — only changes the age-based HRmax estimate
  hrRest: null,     // bpm, morning resting HR
  hrMax: null,      // bpm, measured if you have it
  vo2max: null,     // ml/kg/min, e.g. from your watch
  recent: null,     // { type: 'road'|'trail', km, sec, dplus } one recent all-out race → VO2max (see reference.js)
});

export const O2_J_PER_ML = 20.1;
export const REST_VO2 = 3.5;
export const DRIFT_MAX = 0.05;      // + %HRR after DRIFT_MIN minutes
export const DRIFT_MIN = 120;
export const ECON_DRIFT = 0.06;
/** Cost floor on descents (fraction of flat cost) and terrain multiplier, by technicality. */
export const TERRAIN = Object.freeze({
  smooth: { floor: 0.6, mult: 1.0 }, mixed: { floor: 0.75, mult: 1.08 }, technical: { floor: 0.9, mult: 1.15 },
});

/** Effective energy cost (J/kg/m) on `grade` %, for a course technicality. */
export function effCost(grade, tech = 'mixed') {
  const t = TERRAIN[tech] || TERRAIN.mixed;
  const i = Math.max(-0.45, Math.min(0.45, grade / 100));
  return Math.max(minettiCost(i), t.floor * minettiCost(0)) * t.mult;
}
export const econAt = (minutes) => 1 + ECON_DRIFT * Math.min(1, Math.max(0, minutes) / DRIFT_MIN);

/**
 * Average intensity runners hold for a race of a given duration, as a fraction of HR (≈ VO2) reserve.
 * Anchors: ~90 % for 1 h, then mean race HR of trail runners over 25 / 50 / 80 / 160 km
 * (164, 150, 138, 119 bpm over 2.5 / 6.3 / 11.6 / 25.2 h; Front Physiol 2020, PMC7531437), expressed as %HRR
 * for a typical HRmax 185 / HRrest 50. Interpolated in log(time), extrapolated beyond 50 h.
 */
export const SUSTAINABLE = Object.freeze([
  [60, 0.90], [150, 0.84], [378, 0.74], [696, 0.65], [1512, 0.51], [3000, 0.40],
]);

export function sustainableIntensity(minutes) {
  const a = SUSTAINABLE;
  if (minutes <= a[0][0]) return a[0][1];
  for (let k = 1; k < a.length; k++) {
    if (minutes <= a[k][0]) {
      const f = Math.log(minutes / a[k - 1][0]) / Math.log(a[k][0] / a[k - 1][0]);
      return a[k - 1][1] + f * (a[k][1] - a[k - 1][1]);
    }
  }
  const [t1, v1] = a[a.length - 2], [t2, v2] = a[a.length - 1];
  return Math.max(0.25, v2 + (v2 - v1) * Math.log(minutes / t2) / Math.log(t2 / t1));
}

/** Daniels & Gilbert VDOT from a race: distance (m) in time (s). */
export function danielsVdot(meters, sec) {
  const t = sec / 60, v = meters / t;
  const vo2 = -4.6 + 0.182258 * v + 0.000104 * v * v;
  const pct = 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);
  return vo2 / pct;
}

/** Fill in what can be estimated; returns null when there is not enough to say anything about HR. */
export function resolveRunner(input) {
  if (!input) return null;
  const r = { ...RUNNER_DEFAULTS, ...input };
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(+v) || +v <= 0 ? null : +v);
  const out = { weightKg: num(r.weightKg), packKg: num(r.packKg) ?? 0, age: num(r.age), hrRest: num(r.hrRest), hrMax: num(r.hrMax), vo2max: num(r.vo2max) };
  out.hrMaxSource = out.hrMax ? 'given' : null;
  out.sex = r.sex === 'f' || r.sex === 'm' ? r.sex : null;
  if (!out.hrMax && out.age) {
    if (out.sex === 'f') { out.hrMax = Math.round(206 - 0.88 * out.age); out.hrMaxSource = 'age-f'; }  // Gulati 2010, women
    else { out.hrMax = Math.round(208 - 0.7 * out.age); out.hrMaxSource = 'age'; }                       // Tanaka 2001
  }
  if (out.vo2max && (out.vo2max < VO2_LIMITS[0] || out.vo2max > VO2_LIMITS[1])) { out.vo2Error = 'given'; out.vo2max = null; }
  out.vo2Source = out.vo2max ? 'given' : null;
  const rc = r.recent && num(r.recent.km) && num(r.recent.sec) ? r.recent : null;
  if (!out.vo2max && rc) {
    const ref = { type: rc.type === 'trail' ? 'trail' : 'road', km: +rc.km, sec: +rc.sec, dplus: +rc.dplus || 0 };
    const res = vo2FromReference(ref, REF_DEPS, { weightKg: out.weightKg, packKg: out.packKg });
    if (res.vo2max) { out.vo2max = res.vo2max; out.vo2Source = ref.type === 'trail' ? 'trail' : 'race'; out.recent = ref; }
    else out.recentError = res.error;                 // unreadable or implausible: not used, and said so
  }
  if (!out.vo2max && !out.recentError && out.hrMax && out.hrRest) {   // Uth 2004: rough; never replaces a bad race entry
    const v = 15.3 * out.hrMax / out.hrRest;
    if (v >= VO2_LIMITS[0] && v <= VO2_LIMITS[1]) { out.vo2max = v; out.vo2Source = 'hr'; }
  }
  // how much to trust the estimate: drives the ± range of the recommended time
  out.confidence = { given: 'medium', race: 'high', trail: 'high', hr: 'low' }[out.vo2Source] || null;
  out.load = out.weightKg ? (out.weightKg + out.packKg) / out.weightKg : 1;
  out.hasHR = !!(out.hrMax && out.hrRest && out.hrMax > out.hrRest);
  out.hasFitness = !!out.vo2max;
  if (!out.hasHR && !out.hasFitness && !out.weightKg) return null;
  return out;
}

/** Oxygen uptake (ml/kg/min) moving at `speedMs` on `grade` %, `minutes` into the race. */
export function vo2At(grade, speedMs, load = 1, tech = 'mixed', minutes = 0) {
  return REST_VO2 + effCost(grade, tech) * speedMs * 60 * load * econAt(minutes) / O2_J_PER_ML;
}

/** Speed (m/s) at which VO2 equals `vo2`. */
export function speedForVo2(grade, vo2, load = 1, tech = 'mixed', minutes = 0) {
  return Math.max(0.05, (vo2 - REST_VO2) * O2_J_PER_ML / (effCost(grade, tech) * 60 * load * econAt(minutes)));
}

export const intensityOf = (vo2, runner) => (vo2 - REST_VO2) / (runner.vo2max - REST_VO2);
export const driftAt = (minutes) => DRIFT_MAX * Math.min(1, Math.max(0, minutes) / DRIFT_MIN);
export const hrAt = (intensity, minutes, runner) =>
  runner.hrRest + Math.min(1, intensity + driftAt(minutes)) * (runner.hrMax - runner.hrRest);
/** Intensity (fraction of VO2R) that gives `bpm` after `minutes`. */
export const intensityForHr = (bpm, minutes, runner) =>
  (bpm - runner.hrRest) / (runner.hrMax - runner.hrRest) - driftAt(minutes);

/** Karvonen zones (fraction of HR reserve). */
export const HR_ZONES = Object.freeze([
  { z: 1, lo: 0.0, hi: 0.6 }, { z: 2, lo: 0.6, hi: 0.7 }, { z: 3, lo: 0.7, hi: 0.8 }, { z: 4, lo: 0.8, hi: 0.9 }, { z: 5, lo: 0.9, hi: 9 },
]);
export const zoneBpm = (runner) => HR_ZONES.map(({ z, lo, hi }) => ({
  z, lo: Math.round(runner.hrRest + lo * (runner.hrMax - runner.hrRest)),
  hi: hi > 1 ? runner.hrMax : Math.round(runner.hrRest + hi * (runner.hrMax - runner.hrRest)),
}));

/** Default climb cap: what you can hold for this race, plus 8 % HRR on climbs (≈ top of Z3 for a 9 h race). */
export function autoCap(runner, finishMin) {
  const frac = Math.min(0.9, sustainableIntensity(finishMin) + 0.08);
  return Math.round(runner.hrRest + frac * (runner.hrMax - runner.hrRest));
}

/**
 * Intensity, HR, zones and energy for a finished plan.
 * Uses plan.bins (sec, grade, start/end) and plan.movingAt for the elapsed clock (drift).
 */
export function physiologyForPlan(plan, runner) {
  if (!runner) return null;
  const s = plan.summary, finishMin = s.finishSec / 60, tech = plan.options.technicality;
  let tIntensity = 0, tMoving = 0, kcal = 0;
  const zones = HR_ZONES.map(() => 0);
  const binHr = [];
  for (const bn of plan.bins) {
    const len = bn.endM - bn.startM, v = len / bn.sec;
    const tMid = (plan.movingAt(bn.startM) + plan.movingAt(bn.endM)) / 2 / 60;
    const vo2 = vo2At(bn.grade, v, runner.load, tech, tMid);
    if (runner.weightKg) {
      kcal += (effCost(bn.grade, tech) * econAt(tMid) * (runner.weightKg + runner.packKg) * len + REST_VO2 * runner.weightKg * O2_J_PER_ML * bn.sec / 60) / 4184;
    }
    if (!runner.hasFitness) { binHr.push(null); continue; }
    const it = intensityOf(vo2, runner);
    bn.vo2 = vo2; bn.cost = effCost(bn.grade, tech) * econAt(tMid); bn.drift = driftAt(tMid);
    bn.intensity = it;
    tIntensity += it * bn.sec; tMoving += bn.sec;
    if (runner.hasHR) {
      bn.hr = hrAt(it, tMid, runner);
      const f = (bn.hr - runner.hrRest) / (runner.hrMax - runner.hrRest);
      zones[HR_ZONES.findIndex(z => f < z.hi)] += bn.sec;
      binHr.push(bn.hr);
    }
  }
  const out = {
    runner,
    kcal: runner.weightKg ? kcal : null,
    kcalPerHour: runner.weightKg ? kcal / (s.finishSec / 3600) : null,
    carbKcalShare: runner.weightKg ? (plan.options.carbsPerHour * 4) / (kcal / (s.finishSec / 3600)) : null,
  };
  if (runner.hasFitness) {
    out.meanIntensity = tIntensity / tMoving;
    out.sustainable = sustainableIntensity(finishMin);
    out.ratio = out.meanIntensity / out.sustainable;
  }
  if (runner.hasHR && runner.hasFitness) {
    const span = (a, b) => {
      let w = 0, sum = 0, max = 0;
      for (const bn of plan.bins) {
        const ov = Math.min(bn.endM, b) - Math.max(bn.startM, a);
        if (ov > 0 && bn.hr) { const t = bn.sec * ov / (bn.endM - bn.startM); w += t; sum += bn.hr * t; max = Math.max(max, bn.hr); }
      }
      return w ? { avg: Math.round(sum / w), max: Math.round(max) } : null;
    };
    out.hrAvg = span(0, Infinity).avg;
    out.zones = zoneBpm(runner).map((z, k) => ({ ...z, share: zones[k] / tMoving }));
    plan.legs.forEach(l => { l.hr = span(l.startKm * 1000, l.endKm * 1000); });
    plan.climbs.forEach(c => { c.hr = span(c.startKm * 1000, c.endKm * 1000); });
  }
  return out;
}
