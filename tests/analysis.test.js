import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, smooth, turningPoints, gradeBins, gradeClass, climbCategory, fietsIndex, segmentForRange } from '../src/core/index.js';
import { synthPoints, near } from './helpers.js';

const climb10 = (m) => (m < 1000 ? 500 : m < 3000 ? 500 + (m - 1000) * 0.10 : 700);

test('detects a single 2 km climb at 10% and trims the flat ends', () => {
  const r = analyze({ points: synthPoints(4000, climb10), waypoints: [] });
  assert.equal(r.climbs.length, 1);
  const c = r.climbs[0];
  assert.ok(near(c.startKm, 1, 0.1), `start ${c.startKm}`);
  assert.ok(near(c.endKm, 3, 0.1), `end ${c.endKm}`);
  assert.ok(near(c.gainAbs, 200, 5), `gain ${c.gainAbs}`);
  assert.ok(near(c.avgGrade, 10, 0.8), `avg ${c.avgGrade}`);
  assert.ok(near(c.max1k.grade, 10, 0.5));
  assert.equal(c.rank, 1);
  assert.equal(r.descents.length, 0);
});

test('a short dip inside a climb does not split it', () => {
  // 0-2km: +200m, 2-2.1km: -8m, 2.1-4km: +190m
  const ele = (m) => (m < 2000 ? m * 0.1 : m < 2100 ? 200 - (m - 2000) * 0.08 : 192 + (m - 2100) * 0.1);
  const r = analyze({ points: synthPoints(4000, ele), waypoints: [] });
  assert.equal(r.climbs.length, 1);
  assert.ok(r.climbs[0].gainAbs > 370);
});

test('detects descents with negative grade', () => {
  const r = analyze({ points: synthPoints(4000, (m) => 1000 - climb10(m)), waypoints: [] });
  assert.equal(r.descents.length, 1);
  assert.ok(r.descents[0].avgGrade < -9);
  assert.equal(r.descents[0].type, 'descent');
});

test('flat course: no segments; missing elevation flagged', () => {
  assert.equal(analyze({ points: synthPoints(3000, () => 100) }).climbs.length, 0);
  const r = analyze({ points: synthPoints(3000, () => null) });
  assert.equal(r.hasElevation, false);
  assert.equal(r.climbs.length, 0);
});

test('waypoints are snapped onto the course; far-away ones ignored', () => {
  const r = analyze({
    points: synthPoints(4000, climb10),
    waypoints: [{ lat: 11.9 + 1500 / 111320, lon: 108.4, name: 'CP A' }, { lat: 0, lon: 0, name: 'far' }],
  });
  assert.equal(r.waypoints.length, 1);
  assert.ok(near(r.waypoints[0].km, 1.5, 0.02));
});

test('segmentForRange builds a custom segment', () => {
  const r = analyze({ points: synthPoints(4000, climb10) });
  const s = segmentForRange(r.profile, 1.5, 2.5);
  assert.equal(s.type, 'climb');
  assert.equal(s.rank, null);
  assert.ok(near(s.gainAbs, 100, 3));
  assert.equal(segmentForRange(r.profile, 1, 1.01), null);
});

test('helpers', () => {
  assert.deepEqual(Array.from(smooth([0, 0, 3, 0, 0], 20, 10)), [0, 1, 1, 1, 0]);
  assert.deepEqual(turningPoints([0, 5, 20, 15, 2, 30], 10), [0, 2, 4, 5]);
  assert.equal(gradeClass(-13), 4);
  assert.equal(climbCategory(33000), 'Cat 2');
  assert.equal(fietsIndex(100, 1000), 1);
  const prof = { dist: Float64Array.from([0, 10, 20, 30, 40]), step: 10 };
  const bins = gradeBins(prof, [0, 0.1, 0.2, 2, 4], 0, 4, 10);
  assert.deepEqual(bins.map(b => b.cls), [0, 5]);
});
