// Reference race: distance-aware time parsing, validation, road VDOT and trail calibration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGPX, analyze, parseRaceTime, checkReference, vo2FromReference, resolveRunner, predictFinish, syntheticCourse } from '../src/core/index.js';
import { parseRecent } from '../src/ui/strategy-panel.js';

const H = 3600, M = 60;

test('time parsing is distance-aware', () => {
  assert.equal(parseRaceTime('48:00', 10), 48 * M);          // 10 km: mm:ss
  assert.equal(parseRaceTime('25:00', 5), 25 * M);
  assert.equal(parseRaceTime('22:30', 5), 22 * M + 30);
  assert.equal(parseRaceTime('1:50', 21.0975), H + 50 * M);   // half: h:mm
  assert.equal(parseRaceTime('3:55', 42.195), 3 * H + 55 * M);
  assert.equal(parseRaceTime('0:48:00', 10), 48 * M);         // h:mm:ss always
  assert.equal(parseRaceTime('4:30:00', 30, 'trail'), 4.5 * H);
  assert.equal(parseRaceTime('4:30', 30, 'trail'), 4.5 * H);
  assert.equal(parseRaceTime('1h50', 21.0975), H + 50 * M);
  assert.equal(parseRaceTime('1 giờ 50 phút', 21.0975), H + 50 * M);
  assert.equal(parseRaceTime('48p', 10), 48 * M);
  assert.equal(parseRaceTime('48m', 10), 48 * M);
  assert.equal(parseRaceTime('48', 10), 48 * M);
  assert.ok(Number.isNaN(parseRaceTime('abc', 10)));
  // the old free-text field now reads "10k 48:00" as 48 minutes (it used to be 48 hours)
  assert.deepEqual(parseRecent('10k 48:00'), { type: 'road', km: 10, sec: 48 * M });
});

test('implausible results are rejected, never turned into a VO2max', () => {
  assert.equal(checkReference({ type: 'road', km: 10, sec: 48 * H }).error, 'pace');
  assert.equal(checkReference({ type: 'road', km: 10, sec: 4 * M }).error, 'pace');
  assert.equal(checkReference({ type: 'road', km: 0, sec: 3000 }).error, 'distance');
  assert.equal(checkReference({ type: 'road', km: 10, sec: NaN }).error, 'time');
  const r = resolveRunner({ weightKg: 62, age: 35, hrRest: 52, recent: { type: 'road', km: 10, sec: 48 * H } });
  assert.equal(r.recentError, 'pace');
  assert.equal(r.vo2max, null);                    // no silent fallback to the HR-only estimate
  assert.equal(resolveRunner({ age: 35, hrRest: 52, vo2max: 140 }).vo2Error, 'given');
});

test('road reference: Daniels VDOT', () => {
  const v = vo2FromReference({ type: 'road', km: 10, sec: 48 * M });
  assert.ok(Math.abs(v.vo2max - 42.0) < 0.3 && v.method === 'road');
});

test('trail reference is calibrated with the model and stays consistent with it', () => {
  const syn = analyze(syntheticCourse(52, 2300));
  assert.ok(Math.abs(syn.totalKm - 52) < 0.1 && Math.abs(syn.ascent - 2300) < 100 && syn.waypoints.length >= 3);
  const ref = { type: 'trail', km: 52, dplus: 2300, sec: 9 * H + 8 * M };
  const runner = { weightKg: 62, packKg: 2.5, recent: ref };
  const rr = resolveRunner(runner);
  assert.equal(rr.vo2Source, 'trail');
  // on the synthetic course itself, the calibrated runner finishes in the race time
  assert.ok(Math.abs(predictFinish(syn, { runner }) - ref.sec) < 120);
  // on the real Prenn course (52 km, +2318 m) the estimate lands close to the same time
  const prenn = analyze(parseGPX(fs.readFileSync('samples/55km-prenn-trail-summit-2026.gpx', 'utf8')));
  const t = predictFinish(prenn, { runner });
  assert.ok(Math.abs(t - ref.sec) / ref.sec < 0.05, `Prenn ${t / H} h`);
  // a road HM in 1:50 and this trail result describe a similar runner
  const road = resolveRunner({ weightKg: 62, packKg: 2.5, recent: { type: 'road', km: 21.0975, sec: H + 50 * M } });
  assert.ok(Math.abs(road.vo2max - rr.vo2max) < 2);
});
