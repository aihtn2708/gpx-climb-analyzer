/**
 * Improvement plan: when the target is faster than the finish time your fitness supports,
 * quantify (with the same course model) what each lever is worth, how much aerobic fitness
 * would still be missing, whether that is reachable before race day, and a phased training plan.
 *
 * Levers, applied one after another (cumulative), each re-running predictFinish:
 *   1. stops      race-day execution: "racer" stop style instead of the current one
 *   2. pack       1 kg lighter pack (not below 1.5 kg)
 *   3. durability fatigue resistance from long runs / back-to-back: +2 % of HR reserve held over the race
 *   4. descents   descending skill: descent time floor 0.05 lower (≈ 6 % faster on runnable descents).
 *                 Descents are limited by technique, not energy, so this one is measured directly: the time
 *                 saved on descents at the same flat pace everywhere else; the saving is carried forward.
 *   5. aerobic    VO2max: the gain still needed after 1–4, solved by bisection
 *
 * Reachable VO2max gain is an assumption of the model, by current level, per 4 weeks of structured
 * training (beginners gain quickly; highly trained runners may gain ~1 % a year):
 *   < 40: 3 %   40–50: 2 %   50–60: 1 %   ≥ 60: 0.3 %     capped at 12 % in total; taper weeks don't count.
 *
 * Pure: no DOM, no network.
 */
import { predictFinish, planRace, STOP_PROFILES, TECHNICALITY } from './strategy.js';
import { resolveRunner } from './physiology.js';

export const VO2_GAIN_PER_4W = Object.freeze([[40, 0.03], [50, 0.02], [60, 0.01], [Infinity, 0.003]]);
export const VO2_GAIN_CAP = 0.12;
export const GAP_THRESHOLD = 0.02;           // plan only when the target is ≥ 2 % faster than the estimate
export const DURABILITY_GAIN = 0.02;      // + fraction of HR reserve held (assumption)
export const DESCENT_GAIN = 0.05;         // − descent time floor (assumption)

export const vo2GainRate = (vo2) => VO2_GAIN_PER_4W.find(([lim]) => vo2 < lim)[1];

/** Weeks from `today` (YYYY-MM-DD) to the race date, or null. */
export function weeksUntil(date, today) {
  if (!date || !today) return null;
  const d = (Date.parse(date) - Date.parse(today)) / (7 * 86400e3);
  return Number.isFinite(d) ? Math.max(0, Math.floor(d)) : null;
}

/**
 * @param analysis  course analysis
 * @param options   planRace options with targetSec and a runner that has fitness (VO2max or a race)
 * @param ctx       { weeks?: number, today?: 'YYYY-MM-DD' } — weeks to race day (default from options.date, else 12)
 */
export function improvementPlan(analysis, options, ctx = {}) {
  const runner = resolveRunner(options.runner);
  if (!runner || !runner.hasFitness || !(options.targetSec > 0)) return null;
  const target = options.targetSec;
  const base = { ...options, runner: { ...options.runner, vo2max: runner.vo2max, recent: null } };
  const predicted = predictFinish(analysis, base);
  if (!predicted) return null;
  const gapSec = predicted - target;
  const out = { targetSec: target, predictedSec: predicted, gapSec, gapPct: gapSec / predicted, vo2max: runner.vo2max, levers: [], needed: gapSec / predicted >= GAP_THRESHOLD };
  if (!out.needed) return out;

  // 1–4: cumulative levers
  let cur = base, curT = predicted, bonus = 0;     // bonus: seconds saved by levers predictFinish can't see
  const tryLever = (key, next, detail) => {
    const p = predictFinish(analysis, next);
    const t = p ? p - bonus : null;
    if (!t) return;
    out.levers.push({ key, detail, fromSec: curT, toSec: t, savedSec: curT - t });
    cur = next; curT = t;
  };
  const style = options.stopProfile || 'typical';
  if (style !== 'racer' && STOP_PROFILES.racer) tryLever('stops', { ...cur, stopProfile: 'racer', stopMinutes: {} }, { from: style, to: 'racer' });
  const pack = runner.packKg;
  if (runner.weightKg && pack > 1.5) {
    const to = Math.max(1.5, pack - 1);
    tryLever('pack', { ...cur, runner: { ...cur.runner, packKg: to } }, { from: pack, to });
  }
  tryLever('durability', { ...cur, holdShift: (cur.holdShift || 0) + DURABILITY_GAIN }, { gain: DURABILITY_GAIN });
  const floor = options.descentFloor ?? TECHNICALITY[options.technicality || 'mixed'] ?? TECHNICALITY.mixed;
  if (floor - DESCENT_GAIN >= 0.6) {
    const at = planRace(analysis, { ...cur, targetSec: curT + bonus, holdShift: cur.holdShift, _inner: true });
    const faster = planRace(analysis, { ...cur, targetSec: null, flatPaceSec: at.summary.flatPaceSec, descentFloor: floor - DESCENT_GAIN, legTimes: {}, hrCap: null, _inner: true });
    const saved = Math.max(0, at.summary.finishSec - faster.summary.finishSec);
    out.levers.push({ key: 'descents', detail: { from: floor, to: floor - DESCENT_GAIN }, fromSec: curT, toSec: curT - saved, savedSec: saved });
    bonus += saved; curT -= saved;
  }
  out.afterLeversSec = curT;

  // 5: aerobic fitness still needed
  const v0 = runner.vo2max;
  const at = (v) => { const t = predictFinish(analysis, { ...cur, runner: { ...cur.runner, vo2max: v } }); return t ? t - bonus : null; };
  let vNeed = v0;
  if (curT > target) {
    let lo = v0, hi = v0 * 1.6;
    if ((at(hi) || Infinity) > target) vNeed = null;            // not even +60 %
    else {
      for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2; if ((at(mid) || Infinity) > target) lo = mid; else hi = mid; }
      vNeed = hi;
    }
  }
  const weeks = ctx.weeks ?? weeksUntil(options.date, ctx.today) ?? 12;
  const taper = weeks >= 8 ? 2 : weeks >= 3 ? 1 : 0;
  const rate = vo2GainRate(v0);
  const reachable = Math.min(VO2_GAIN_CAP, rate * Math.max(0, weeks - taper) / 4);
  out.aerobic = {
    vo2Needed: vNeed, gainPct: vNeed == null ? null : vNeed / v0 - 1, ratePer4w: rate, reachablePct: reachable,
    weeksNeeded: vNeed == null ? null : Math.ceil(Math.max(0, vNeed / v0 - 1) / rate * 4) + taper,
  };
  out.weeks = weeks;
  out.weeksFromDate = weeksUntil(options.date, ctx.today) != null;
  out.feasible = vNeed != null && vNeed / v0 - 1 <= reachable + 1e-9;
  out.realisticSec = out.feasible ? target : at(v0 * (1 + reachable));
  out.phases = trainingPhases(analysis, out, options, { weeks, taper });
  return out;
}

/**
 * Phased training plan. Volumes are coaching rules of thumb scaled to the course, not study results:
 * weekly climbing ≈ 0.6 / 0.9 / 1.2 × race D+ (base / build / peak), long run ≈ 30 / 45 / 60 % of the
 * target time (capped 2.5 / 4 / 6 h). Taper: volume −41–60 % for ~2 weeks, intensity kept (Bosquet 2007).
 */
export function trainingPhases(analysis, plan, options, { weeks, taper }) {
  const W = Math.max(0, weeks), R = Math.max(0, W - taper);
  const T = plan.targetSec / 3600, up = analysis.ascent;
  const hard = [...analysis.climbs].sort((a, b) => b.fiets - a.fiets)[0] || null;
  const lev = Object.fromEntries(plan.levers.map(l => [l.key, l]));
  const aerobic = plan.aerobic && plan.aerobic.gainPct > 0;
  const carbs = options.carbsPerHour || 60;
  let nb = Math.round(R * 0.4), nbu = Math.round(R * 0.35), np = R - nb - nbu;
  if (R < 4) { nb = 0; nbu = Math.max(0, R - 1); np = R - nbu; }
  const phase = (key, n, dplus, longH, sessions) => (n > 0 ? { key, weeks: n, dplusWeek: Math.round(up * dplus / 50) * 50, longRunH: Math.round(longH * 2) / 2, sessions } : null);
  const climbSess = hard ? { k: 'hillRepeats', grade: Math.round(hard.avgGrade), lengthM: Math.round(Math.min(hard.lengthKm * 1000, 800) / 100) * 100, fromKm: Math.round(hard.startKm * 10) / 10, toKm: Math.round(hard.endKm * 10) / 10 } : { k: 'hillRepeats', grade: 10, lengthM: 400 };
  return [
    phase('base', nb, 0.6, Math.min(2.5, 0.3 * T), [
      { k: 'easyZ2' }, climbSess, { k: 'strength' }, { k: 'gut', from: Math.max(30, carbs - 30), to: carbs - 10 },
    ]),
    phase('build', nbu, 0.9, Math.min(4, 0.45 * T), [
      aerobic ? { k: 'vo2Intervals' } : { k: 'threshold' }, { k: 'threshold' }, { ...climbSess, k: 'hillRepeatsLong' },
      lev.descents ? { k: 'descents' } : null, { k: 'gut', from: carbs - 10, to: carbs }, lev.pack ? { k: 'packTrain' } : null,
    ].filter(Boolean)),
    phase('peak', np, 1.2, Math.min(6, 0.6 * T), [
      { k: 'backToBack' }, aerobic ? { k: 'vo2Intervals' } : null, { k: 'raceSim' }, lev.stops ? { k: 'stopDrill' } : null,
      lev.descents ? { k: 'descents' } : null,
    ].filter(Boolean)),
    taper ? { key: 'taper', weeks: taper, dplusWeek: Math.round(up * 0.5 / 50) * 50, longRunH: Math.round(Math.min(2, 0.25 * T) * 2) / 2, sessions: [{ k: 'taper' }, { k: 'sharpen' }] } : null,
  ].filter(Boolean);
}
