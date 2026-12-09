// Regression test on the real sample course (55 km Prenn Trail Summit 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGPX, analyze } from '../src/core/index.js';
import { near } from './helpers.js';

const gpx = parseGPX(fs.readFileSync(new URL('../samples/55km-prenn-trail-summit-2026.gpx', import.meta.url), 'utf8'));
const r = analyze(gpx);

test('course summary', () => {
  assert.equal(r.name, '55km - Prenn Trail Summit 2026');
  assert.ok(near(r.totalKm, 52.35, 0.05));
  assert.ok(near(r.ascent, 2318, 10));
  assert.equal(r.climbs.length, 12);
  assert.deepEqual(r.waypoints.map(w => w.name), ['CP L1', 'CP C1', 'CP C2', 'CP 14', 'CP15', 'CP16']);
});

test('km 19–22 climb matches the race poster (19.09–21.67, 326 m, 18% steepest 1 km from 20.67)', () => {
  const c = r.climbs.find(s => s.startKm > 18.5 && s.startKm < 19.5);
  assert.ok(c, 'climb found');
  assert.ok(near(c.startKm, 19.09, 0.1), `start ${c.startKm}`);
  assert.ok(near(c.endKm, 21.67, 0.2), `end ${c.endKm}`);
  assert.ok(near(c.gainAbs, 326, 10), `gain ${c.gainAbs}`);
  assert.ok(near(c.max1k.grade, 18, 0.5), `max1k ${c.max1k.grade}`);
  assert.ok(near(c.max1k.startKm, 20.67, 0.1));
  assert.ok(near(c.max100.grade, 24, 1.5));
  const cp = r.waypoints.find(w => w.name === 'CP C2');
  assert.ok(c.startKm - cp.km < 1, 'starts within 1 km after CP C2');
});
