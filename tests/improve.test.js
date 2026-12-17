// Recommended finish time, improvement plan, and sex-specific HRmax.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGPX, analyze, predictFinish, improvementPlan, resolveRunner, weeksUntil, vo2GainRate, planRace } from '../src/core/index.js';
import { near } from './helpers.js';

const r = analyze(parseGPX(fs.readFileSync('samples/55km-prenn-trail-summit-2026.gpx', 'utf8')));
const runner = { weightKg: 62, packKg: 2.5, age: 35, hrRest: 52, recent: { km: 21.0975, sec: 6600 } };

test('sex: Gulati HRmax for women, Tanaka otherwise; a measured HRmax always wins', () => {
  assert.equal(resolveRunner({ age: 35, hrRest: 52, sex: 'f' }).hrMax, Math.round(206 - 0.88 * 35));
  assert.equal(resolveRunner({ age: 35, hrRest: 52, sex: 'f' }).hrMaxSource, 'age-f');
  assert.equal(resolveRunner({ age: 35, hrRest: 52, sex: 'm' }).hrMax, Math.round(208 - 0.7 * 35));
  assert.equal(resolveRunner({ age: 35, hrRest: 52 }).hrMax, Math.round(208 - 0.7 * 35));
  assert.equal(resolveRunner({ age: 35, hrRest: 52, hrMax: 190, sex: 'f' }).hrMax, 190);
  // sex does not change the fitness-based finish (VO2max / race already describe the runner)
  const a = predictFinish(r, { runner: { ...runner, sex: 'f' } }), b = predictFinish(r, { runner: { ...runner, sex: 'm' } });
  assert.equal(a, b);
});

test('recommendation range brackets the estimate', () => {
  const sec = predictFinish(r, { runner });
  const lo = predictFinish(r, { runner, holdShift: 0.03 }), hi = predictFinish(r, { runner, holdShift: -0.03 });
  assert.ok(lo < sec && sec < hi);
});

test('no improvement plan when the target is at or slower than the estimate', () => {
  const sec = predictFinish(r, { runner });
  assert.equal(improvementPlan(r, { targetSec: sec, runner }).needed, false);
  assert.equal(improvementPlan(r, { targetSec: sec * 1.1, runner }).needed, false);
  assert.equal(improvementPlan(r, { targetSec: 8 * 3600 }), null);            // no fitness → no plan
});

test('levers save time in turn; the aerobic gain closes the rest; feasibility follows the weeks', () => {
  const p = improvementPlan(r, { targetSec: 8 * 3600, runner }, { weeks: 12 });
  assert.ok(p.needed);
  assert.deepEqual(p.levers.map(l => l.key), ['stops', 'pack', 'durability', 'descents']);
  for (const l of p.levers) assert.ok(l.savedSec > 0 && near(l.fromSec - l.toSec, l.savedSec, 1e-6));
  for (let k = 1; k < p.levers.length; k++) assert.equal(p.levers[k].fromSec, p.levers[k - 1].toSec);
  assert.ok(p.aerobic.gainPct > 0 && p.aerobic.vo2Needed > p.vo2max);
  assert.equal(p.feasible, p.aerobic.gainPct <= p.aerobic.reachablePct);
  assert.equal(p.weeks, 12);
  assert.equal(p.phases.reduce((t, ph) => t + ph.weeks, 0), 12);
  assert.equal(p.phases.at(-1).key, 'taper');
  // much faster target in few weeks → not feasible, with a realistic target between the two
  const q = improvementPlan(r, { targetSec: 7 * 3600, runner }, { weeks: 8 });
  assert.equal(q.feasible, false);
  assert.ok(q.realisticSec > 7 * 3600 && q.realisticSec < q.predictedSec);
  // the realistic target is itself feasible in the same time
  const q2 = improvementPlan(r, { targetSec: Math.ceil(q.realisticSec / 60) * 60, runner }, { weeks: 8 });
  assert.ok(!q2.needed || q2.feasible);
});

test('helpers: weeks to race day, VO2max gain rate by level', () => {
  assert.equal(weeksUntil('2027-03-18', '2026-12-17'), 13);
  assert.equal(weeksUntil('2026-12-01', '2026-12-17'), 0);
  assert.equal(weeksUntil(null, '2026-12-17'), null);
  assert.ok(vo2GainRate(35) > vo2GainRate(45) && vo2GainRate(45) > vo2GainRate(55) && vo2GainRate(55) > vo2GainRate(65));
  const p = planRace(r, { targetSec: 9 * 3600, descentFloor: 0.7 }), q = planRace(r, { targetSec: 9 * 3600 });
  assert.ok(near(p.summary.finishSec, q.summary.finishSec, 1) && p.summary.flatPaceSec > q.summary.flatPaceSec);
});
