// Runner physiology: VO2max / HRmax estimates, intensity → HR, fitness-based finish, HR cap, energy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseGPX, analyze, planRace, planRecord, toRaceCardHTML, resolveRunner, danielsVdot, sustainableIntensity, vo2At, speedForVo2,
} from '../src/core/index.js';
import { near } from './helpers.js';

const r = analyze(parseGPX(fs.readFileSync('samples/55km-prenn-trail-summit-2026.gpx', 'utf8')));
const T = 9 * 3600;
const runner = (hmSec, extra = {}) => ({ weightKg: 62, packKg: 2.5, age: 35, hrRest: 52, recent: { km: 21.0975, sec: hmSec }, ...extra });

test('estimates: Daniels VDOT, Tanaka HRmax, Uth VO2max, sustainable intensity', () => {
  assert.ok(near(danielsVdot(21097.5, 6600), 40.4, 0.3));       // HM 1:50
  assert.ok(near(danielsVdot(42195, 3 * 3600), 53.5, 0.6));     // marathon 3:00
  const a = resolveRunner({ age: 35, hrRest: 52 });
  assert.equal(a.hrMax, 184); assert.equal(a.hrMaxSource, 'age');
  assert.equal(a.vo2Source, 'hr'); assert.ok(near(a.vo2max, 15.3 * 184 / 52, 1e-9));
  assert.equal(resolveRunner({ age: 35, hrRest: 52, vo2max: 55 }).vo2Source, 'given');
  assert.equal(resolveRunner({}), null);
  assert.ok(sustainableIntensity(60) > sustainableIntensity(540) && sustainableIntensity(540) > sustainableIntensity(1500));
  assert.ok(near(sustainableIntensity(378), 0.74, 1e-9));
  const v = speedForVo2(10, 40, 1.04, 'mixed', 30);
  assert.ok(near(vo2At(10, v, 1.04, 'mixed', 30), 40, 1e-9));   // inverse
  assert.ok(vo2At(10, 2, 1.1) > vo2At(10, 2, 1.0));              // a heavier pack costs more
});

test('fitness-based finish: fitter runners get faster estimates, near the race-day range', () => {
  const [fast, mid, slow] = [5400, 6600, 8400].map(hm => planRace(r, { targetSec: T, runner: runner(hm) }).physio.predictedSec);
  assert.ok(fast < mid && mid < slow);
  assert.ok(mid > 8 * 3600 && mid < 10.5 * 3600, `HM 1:50 → ${mid / 3600} h`);
  const p = planRace(r, { targetSec: mid, runner: runner(6600) });
  assert.ok(near(p.physio.meanIntensity, p.physio.sustainable, 0.01));  // at the estimate, need ≈ hold
});

test('heart rate: zones sum to 1, legs and climbs carry HR, drift raises late HR', () => {
  const p = planRace(r, { targetSec: T, runner: runner(6600) });
  const ph = p.physio;
  assert.ok(near(ph.zones.reduce((t, z) => t + z.share, 0), 1, 1e-9));
  assert.ok(p.legs.every(l => l.hr && l.hr.avg > 52 && l.hr.max <= 184));
  assert.ok(p.climbs.every(c => c.hr));
  assert.ok(ph.hrAvg > 120 && ph.hrAvg < 170);
  assert.ok(ph.kcal > 3000 && ph.kcal < 6000);
});

test('HR cap: slows sections above the cap, keeps the target, warns when impossible', () => {
  const base = planRace(r, { targetSec: T, runner: runner(6600), climbEffort: 1 });
  const cap = 150;
  const p = planRace(r, { targetSec: T, runner: runner(6600), climbEffort: 1, hrCap: cap });
  assert.equal(p.physio.capOk, true);
  assert.ok(p.physio.cappedKm > 0);
  assert.ok(near(p.summary.finishSec, T, 2));
  assert.ok(Math.max(...p.bins.map(b => b.hr)) <= cap + 0.5);
  assert.ok(Math.max(...base.bins.map(b => b.hr)) > cap);
  const bad = planRace(r, { targetSec: T, runner: runner(6600), hrCap: 125 });
  assert.equal(bad.physio.capOk, false);
  assert.ok(bad.advice.some(a => /125 bpm/.test(a.text)));
  const auto = planRace(r, { targetSec: T, runner: runner(6600), hrCap: 'auto' });
  assert.ok(auto.physio.capBpm > 140 && auto.physio.capBpm < 165);
});

test('exports carry physiology; card reminds the HR cap', () => {
  const p = planRace(r, { targetSec: T, runner: runner(6600), hrCap: 'auto' });
  const rec = planRecord(r, p);
  assert.equal(rec.physiology.hrCap, p.physio.capBpm);
  assert.ok(rec.physiology.predicted && rec.stations[0].hrAvg);
  assert.match(toRaceCardHTML(r, p, rec, { size: 'a6' }), new RegExp(`HR ≤ ${p.physio.capBpm}`));
  assert.equal(planRace(r, { targetSec: T }).physio, undefined);   // no runner → unchanged plan
});
