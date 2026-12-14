import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGPX, analyze } from '../src/core/index.js';
import {
  planRace, gradeFactor, minettiCost, parseDuration, parsePace, fmtDuration, fmtPace, fmtClock, modeForGrade, TECHNICALITY,
} from '../src/core/strategy.js';
import { synthPoints, near } from './helpers.js';

const prenn = analyze(parseGPX(fs.readFileSync(new URL('../samples/55km-prenn-trail-summit-2026.gpx', import.meta.url), 'utf8')));

test('parsing and formatting helpers', () => {
  for (const [t, v] of [['9', 32400], ['9:30', 34200], ['sub 9:30', 34200], ['9h30', 34200], ['dưới 10h', 36000], ['09:30:15', 34215], ['10h', 36000], ['9h30m', 34200]]) {
    assert.equal(parseDuration(t), v, t);
  }
  assert.ok(Number.isNaN(parseDuration('abc')));
  assert.equal(parsePace('7:54'), 474);
  assert.equal(fmtDuration(32399.6), '9:00');
  assert.equal(fmtPace(474), '7:54');
  assert.equal(fmtClock('05:00', 9 * 3600), '14:00');
  assert.equal(fmtClock('22:00', 5 * 3600), '03:00 +1');
});

test('grade model: Minetti flat cost, steeper = slower, descents capped by technicality', () => {
  assert.equal(minettiCost(0), 3.6);
  assert.equal(gradeFactor(0), 1);
  assert.ok(gradeFactor(10) > gradeFactor(5) && gradeFactor(20) > gradeFactor(10));
  assert.equal(gradeFactor(-20, TECHNICALITY.technical), TECHNICALITY.technical);
  assert.ok(gradeFactor(-20, TECHNICALITY.smooth) < gradeFactor(-20, TECHNICALITY.technical));
  assert.equal(modeForGrade(15), 'hike'); assert.equal(modeForGrade(8), 'mixed');
  assert.equal(modeForGrade(0), 'run'); assert.equal(modeForGrade(-15), 'steepDown');
});

test('flat 10 km, no fatigue: plan pace equals the target pace', () => {
  const r = analyze({ points: synthPoints(10_000, () => 100) });
  const p = planRace(r, { targetSec: 3000, fatigue: 0 });
  assert.ok(near(p.summary.flatPaceSec, 3000 / (r.profile.dist.at(-1) / 1000), 1e-6));
  assert.ok(near(p.summary.finishSec, 3000, 1e-6));
  assert.equal(p.legs.length, 1);
});

test('Prenn sub 9:00: hits the target exactly, includes stops, splits add up', () => {
  const p = planRace(prenn, { targetSec: 9 * 3600, stopSec: 120, startTime: '05:00' });
  const s = p.summary;
  assert.ok(near(s.finishSec, 32400, 0.5));
  assert.equal(s.aidCount, 6);
  assert.equal(s.stopsSec, 720);
  assert.equal(s.finishClock, '14:00');
  assert.ok(near(p.legs.reduce((t, l) => t + l.movingSec, 0), s.movingSec, 0.5));
  assert.ok(near(p.splits.reduce((t, x) => t + x.sec, 0), s.movingSec, 0.5));
  assert.equal(p.legs[p.legs.length - 1].arriveClock, '14:00');
  // arrival times strictly increase
  p.legs.reduce((prev, l) => { assert.ok(l.arriveSec > prev); return l.arriveSec; }, 0);
});

test('Prenn: the km 19–22 climb is a power-hike, slower than flat, climbing 300–800 m/h', () => {
  const p = planRace(prenn, { targetSec: 9 * 3600 });
  const c = p.climbs.find(x => x.startKm > 19 && x.startKm < 19.2);
  assert.equal(c.mode, 'hike');
  assert.ok(c.paceSec > p.summary.flatPaceSec * 1.8);
  assert.ok(c.vam > 300 && c.vam < 800, `vam ${c.vam}`);
  assert.ok(p.advice.some(a => a.kind === 'climb' && a.text.includes('19.1')));
});

test('faster target → faster everywhere; flat-pace "what if" mode round-trips', () => {
  const a = planRace(prenn, { targetSec: 8 * 3600 }), b = planRace(prenn, { targetSec: 10 * 3600 });
  a.legs.forEach((l, k) => assert.ok(l.movingSec < b.legs[k].movingSec));
  const back = planRace(prenn, { flatPaceSec: a.summary.flatPaceSec });
  assert.ok(near(back.summary.finishSec, 8 * 3600, 0.5));
});

test('fatigue slows the second half relative to the first', () => {
  const flat = analyze({ points: synthPoints(20_000, () => 100) });
  const p0 = planRace(flat, { targetSec: 7200, fatigue: 0 }), p2 = planRace(flat, { targetSec: 7200, fatigue: 0.2 });
  assert.ok(near(p0.summary.firstHalfSec, p0.summary.secondHalfSec, 1));
  // linear drift 1 → 1.2: halves average 1.05 vs 1.15 → second half ≈ 9.5% slower
  assert.ok(near(p2.summary.secondHalfSec / p2.summary.firstHalfSec, 1.15 / 1.05, 0.01));
});

test('advice: covers overview, climbs, logistics and nutrition in both languages', () => {
  for (const lang of ['vi', 'en']) {
    const kinds = new Set(planRace(prenn, { targetSec: 9 * 3600, lang }).advice.map(a => a.kind));
    for (const k of ['overview', 'climb', 'logistics', 'nutrition', 'descent']) assert.ok(kinds.has(k), `${lang} ${k}`);
  }
  assert.ok(planRace(prenn, { targetSec: 4 * 3600 }).advice.some(a => a.kind === 'feasibility'), 'flags elite-level target');
});

test('target shorter than stops is rejected', () => {
  assert.throws(() => planRace(prenn, { targetSec: 300, stopSec: 120 }), /shorter than the aid-station stops/);
});
