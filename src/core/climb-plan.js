/**
 * The race plan for one segment (a ranked climb, a descent or any custom km range): when you get there,
 * how long it takes, how to move, heart rate, fuel, and clock ticks along it. Used by the poster.
 *
 * Pure: no DOM, no network.
 */
import { fmtClock, fmtDuration } from './strategy.js';

const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * @param analysis course analysis
 * @param plan     planRace() result
 * @param seg      segment { type, startKm, endKm, lengthKm, gainAbs, ... }
 * @param opts     { gelCarbs = 25, tickMin } — tick spacing in minutes (default 5 / 10 / 20 by duration)
 */
export function climbStrategy(analysis, plan, seg, opts = {}) {
  if (!plan || !seg) return null;
  const o = plan.options, s0 = seg.startKm * 1000, s1 = seg.endKm * 1000;
  const arriveSec = plan.elapsedAt(seg.startKm), topSec = plan.elapsedAt(seg.endKm);
  const movingSec = plan.movingAt(s1) - plan.movingAt(s0);
  if (!(movingSec > 0)) return null;
  const climb = seg.type !== 'descent';
  const gain = Math.abs(seg.gainAbs ?? 0);

  // how the plan moves on it: time share of each mode, HR over it
  const modeSec = {};
  let hrW = 0, hrSum = 0, hrMax = 0;
  for (const bn of plan.bins) {
    const ov = overlap(bn.startM, bn.endM, s0, s1);
    if (!ov) continue;
    const t = bn.sec * ov / (bn.endM - bn.startM);
    modeSec[bn.mode] = (modeSec[bn.mode] || 0) + t;
    if (bn.hr) { hrW += t; hrSum += bn.hr * t; hrMax = Math.max(hrMax, bn.hr); }
  }
  const mode = Object.entries(modeSec).sort((a, b) => b[1] - a[1])[0]?.[0] || (climb ? 'hike' : 'down');

  // context: checkpoints before / inside / after, the leg it belongs to
  const legs = plan.legs || [];
  const prev = legs.filter(l => l.endKm <= seg.startKm + 0.05).at(-1) || null;
  const inside = legs.filter(l => l.endKm > seg.startKm + 0.05 && l.endKm < seg.endKm - 0.05);
  const leg = legs.find(l => l.endKm >= (seg.startKm + seg.endKm) / 2) || legs.at(-1) || null;

  // dark?
  const dark = plan.daylight ? plan.daylight.dark.some(d => overlap(d.fromKm, d.toKm, seg.startKm, seg.endKm) > 0) : false;

  // fuel over the segment
  const h = movingSec / 3600, gelCarbs = opts.gelCarbs || 25;
  const carbsG = o.carbsPerHour * h, fluidMl = o.fluidPerHour * h;

  // clock ticks along it
  const tickMin = opts.tickMin || (movingSec <= 30 * 60 ? 5 : movingSec <= 100 * 60 ? 10 : 20);
  const ticks = [];
  const first = Math.ceil((arriveSec + 60) / (tickMin * 60)) * tickMin * 60;    // round clock minutes
  for (let t = first; t < topSec - 60; t += tickMin * 60) {
    const km = plan.kmAtElapsed(t);
    if (km > seg.startKm && km < seg.endKm) ticks.push({ km, sec: t, clock: fmtClock(o.startTime, t) });
  }

  const ph = plan.physio;
  return {
    kind: climb ? 'climb' : 'descent',
    targetSec: plan.summary.finishSec, target: fmtDuration(plan.summary.finishSec),
    arriveSec, arriveClock: fmtClock(o.startTime, arriveSec),
    topSec, topClock: fmtClock(o.startTime, topSec),
    movingSec, elapsedSec: topSec - arriveSec, stopsInsideSec: Math.max(0, topSec - arriveSec - movingSec),
    vam: climb && gain ? gain / h : null,
    paceSec: movingSec / Math.max(0.01, seg.lengthKm),
    mode, modeShare: Object.fromEntries(Object.entries(modeSec).map(([k, v]) => [k, v / movingSec])),
    hrAvg: hrW ? Math.round(hrSum / hrW) : null, hrMax: hrW ? Math.round(hrMax) : null,
    capBpm: ph && ph.capBpm && ph.capOk !== false ? ph.capBpm : null,
    carbsG, fluidMl, gels: carbsG / gelCarbs,
    prevCp: prev ? { name: prev.to, km: prev.endKm, gapKm: seg.startKm - prev.endKm } : null,
    insideCps: inside.map(l => l.to),
    dark,
    weather: leg && leg.weather ? leg.weather : null,
    ticks, tickMin,
    lang: o.lang,
  };
}
