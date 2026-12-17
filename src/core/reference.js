/**
 * Reference performance ("thành tích tham khảo"): one recent race, in a fixed structure, turned into
 * the VO2max the rest of the model uses.
 *
 *   { type: 'road' | 'trail', km, sec, dplus }
 *
 * - road  → Daniels & Gilbert VDOT (calibrated on road races).
 * - trail → calibrated with THIS app's own model: a synthetic course with the same distance and D+ is
 *           built, and VO2max is solved so the fitness-based finish on it equals the race time. A trail
 *           time is then used exactly as the simulation will use it (same cost model, same terrain).
 *
 * Times are parsed by `parseRaceTime`, which is distance-aware: "48:00" for 10 km is 48 min, "1:50" for
 * 21.1 km is 1 h 50; "h:mm:ss" is never ambiguous. Results outside plausible bounds are rejected.
 *
 * Pure: no DOM, no network.
 */
import { danielsVdot } from './physiology.js';

export const RACE_PRESETS = Object.freeze([
  { key: '5k', km: 5 }, { key: '10k', km: 10 }, { key: 'half', km: 21.0975 }, { key: 'marathon', km: 42.195 },
]);
export const PACE_LIMITS = Object.freeze({ road: [2.5 * 60, 15 * 60], trail: [3 * 60, 40 * 60] });   // s/km
export const VO2_LIMITS = Object.freeze([20, 85]);

/**
 * Race time → seconds. Accepts "h:mm:ss", "mm:ss" / "h:mm" (chosen by realistic pace for `km`),
 * "1h50", "1h50m30s", "48m", "48p", "48'30\"", "48 phút". Returns NaN when unreadable.
 */
export function parseRaceTime(text, km, type = 'road') {
  const t = String(text ?? '').trim().toLowerCase().replace(/,/g, '.').replace(/phút|ph|min/g, 'm').replace(/giờ|gio|hr?s?\b/g, 'h').replace(/giây|sec|s\b/g, 's');
  if (!t) return NaN;
  let m;
  if ((m = t.match(/^(\d+):(\d{1,2}):(\d{1,2})$/))) return +m[1] * 3600 + +m[2] * 60 + +m[3];
  if ((m = t.match(/^(\d+):(\d{1,2})$/))) {
    const hm = +m[1] * 3600 + +m[2] * 60, ms = +m[1] * 60 + +m[2];
    const [lo, hi] = PACE_LIMITS[type] || PACE_LIMITS.road;
    const ok = (s) => km > 0 && s / km >= lo && s / km <= hi;
    if (ok(ms) && !ok(hm)) return ms;
    if (ok(hm) && !ok(ms)) return hm;
    return km > 0 && km < 21 ? ms : hm;          // both or neither plausible: short races are mm:ss
  }
  if ((m = t.match(/^(\d+)\s*h\s*(\d{1,2})$/))) return +m[1] * 3600 + +m[2] * 60;       // "1h50"
  if ((m = t.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+(?:\.\d+)?)\s*[m'p])?\s*(?:(\d+(?:\.\d+)?)\s*(?:s|"|''))?$/)) && (m[1] || m[2] || m[3]))
    return (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0));
  if ((m = t.match(/^(\d+(?:\.\d+)?)$/))) return km > 0 && km < 21 ? +m[1] * 60 : +m[1] * 3600;   // bare number: minutes for short races
  return NaN;
}

/** Validate a reference: { ok, error?, paceSec } with error 'time' | 'distance' | 'pace' | 'dplus'. */
export function checkReference(ref) {
  if (!ref || !(ref.km > 0)) return { ok: false, error: 'distance' };
  if (!(ref.sec > 0)) return { ok: false, error: 'time' };
  if (ref.type === 'trail' && !(ref.dplus >= 0)) return { ok: false, error: 'dplus' };
  const type = ref.type === 'trail' ? 'trail' : 'road';
  const paceSec = ref.sec / ref.km;
  const [lo, hi] = PACE_LIMITS[type];
  if (paceSec < lo || paceSec > hi) return { ok: false, error: 'pace', paceSec };
  return { ok: true, paceSec };
}

// ---------------------------------------------------------------- trail calibration
const memo = new Map();

/**
 * A synthetic trail course: `km` long with `dplus` of climbing, in climbs of ~400 m. Each repeat is
 * 35 % up, 35 % down and 30 % flat, so grades look like a real trail rather than one long gentle ramp;
 * a CP every ~10 km, so the race time's aid-station stops are accounted for like in the plan.
 */
export function syntheticCourse(km, dplus) {
  const n = Math.max(1, Math.round(dplus / 400));
  const L = km * 1000, step = 25, rep = L / n, h = dplus / n, pts = [];
  const up = 0.35 * rep, down = 0.35 * rep;
  for (let d = 0; d <= L + 1e-6; d += step) {
    const x = d % rep;
    const ele = 100 + (x < up ? x / up : x < up + down ? 1 - (x - up) / down : 0) * h;
    pts.push({ lat: 10 + d / 111320, lon: 106, ele });
  }
  const waypoints = [];
  const nCp = Math.max(0, Math.round(km / 10) - 1);
  for (let k = 1; k <= nCp; k++) {
    const d = L * k / (nCp + 1);
    waypoints.push({ name: `CP${k}`, lat: 10 + d / 111320, lon: 106 });
  }
  return { name: 'synthetic', points: pts, waypoints };
}

/**
 * VO2max that makes the model's fitness-based finish on a course like the race (distance + D+) equal
 * the race time. `deps` = { analyze, predictFinish } (passed in to keep this module free of cycles).
 */
export function vo2FromTrail(ref, deps, opts = {}) {
  const key = [ref.km, ref.sec, ref.dplus, opts.technicality || 'mixed', opts.weightKg, opts.packKg].join('|');
  if (memo.has(key)) return memo.get(key);
  const course = deps.analyze(syntheticCourse(ref.km, ref.dplus || 0));
  const at = (v) => deps.predictFinish(course, {
    runner: { weightKg: opts.weightKg || 65, packKg: opts.packKg ?? 1.5, vo2max: v }, technicality: opts.technicality || 'mixed',
    stopProfile: opts.stopProfile || 'typical', predict: false,
  });
  let lo = VO2_LIMITS[0], hi = VO2_LIMITS[1], v = null;
  const tLo = at(lo), tHi = at(hi);
  if (tLo && tHi && ref.sec <= tLo && ref.sec >= tHi) {
    for (let k = 0; k < 16; k++) { const mid = (lo + hi) / 2; const t = at(mid); if (!t || t > ref.sec) lo = mid; else hi = mid; }
    v = (lo + hi) / 2;
  }
  if (memo.size > 50) memo.clear();
  memo.set(key, v);
  return v;
}

/**
 * Reference → { vo2max, method, error? }. `deps` is needed for trail results.
 */
export function vo2FromReference(ref, deps, opts = {}) {
  const c = checkReference(ref);
  if (!c.ok) return { vo2max: null, error: c.error, paceSec: c.paceSec };
  const v = ref.type === 'trail' ? (deps ? vo2FromTrail(ref, deps, opts) : null) : danielsVdot(ref.km * 1000, ref.sec);
  if (v == null || !Number.isFinite(v)) return { vo2max: null, error: 'range', paceSec: c.paceSec };
  if (v < VO2_LIMITS[0] || v > VO2_LIMITS[1]) return { vo2max: null, error: 'range', value: v, paceSec: c.paceSec };
  return { vo2max: v, method: ref.type === 'trail' ? 'trail' : 'road', paceSec: c.paceSec };
}
