// Per-climb race plan used by the poster.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGPX, analyze, planRace, climbStrategy, segmentForRange } from '../src/core/index.js';

const r = analyze(parseGPX(fs.readFileSync('samples/55km-prenn-trail-summit-2026.gpx', 'utf8')));
const runner = { weightKg: 62, age: 35, hrRest: 52, recent: { type: 'road', km: 21.0975, sec: 6600 } };

test('climb strategy matches the plan: clocks, moving time, climb rate, ticks', () => {
  const p = planRace(r, { targetSec: 9 * 3600 });
  const seg = r.climbs.find(c => c.rank === 1);
  const s = climbStrategy(r, p, seg);
  const pc = p.climbs.find(c => Math.abs(c.startKm - seg.startKm) < 1e-9);
  assert.equal(s.kind, 'climb');
  assert.equal(s.arriveClock, pc.arriveClock);
  assert.ok(Math.abs(s.movingSec - pc.sec) < 1);
  assert.ok(Math.abs(s.vam - pc.vam) < 1);
  assert.equal(s.mode, 'hike');
  assert.ok(s.topSec > s.arriveSec);
  assert.ok(s.ticks.length >= 2 && s.ticks.every(t => t.km > seg.startKm && t.km < seg.endKm && /^\d\d:\d0$/.test(t.clock)));
  assert.ok(s.gels > 1 && s.gels < 3);
  assert.equal(s.hrAvg, null);                                     // no runner profile → no HR
});

test('with a runner, date and cap: HR, cap, darkness; descents and custom ranges work', () => {
  const p = planRace(r, { targetSec: 9 * 3600, date: '2027-01-24', runner, hrCap: 'auto' });
  const s = climbStrategy(r, p, r.climbs.find(c => c.rank === 1));
  assert.ok(s.hrAvg > 100 && s.hrMax >= s.hrAvg);
  assert.ok(s.capBpm > 140);
  assert.equal(s.dark, true);                                      // km 2.7 at 05:2x in January: before dawn
  const c2 = climbStrategy(r, p, r.climbs.find(c => c.rank === 2));
  assert.equal(c2.prevCp.name, 'CP C2');
  const d = climbStrategy(r, p, r.descents[0]);
  assert.equal(d.kind, 'descent'); assert.equal(d.vam, null);
  const custom = climbStrategy(r, p, segmentForRange(r.profile, 19, 22));
  assert.ok(custom && custom.movingSec > 0);
});
