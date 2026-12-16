import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGPX, analyze } from '../src/core/index.js';
import {
  planRace, gradeFactor, minettiCost, parseDuration, parsePace, fmtDuration, fmtPace, fmtClock, modeForGrade, modeFor,
  stopSecFor, STOP_PROFILES, TECHNICALITY,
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
  // drift ramps to its maximum at 90 % then plateaus: halves average 1.0556 vs 1.1644 → ≈ 10.3 % slower
  assert.ok(near(p2.summary.secondHalfSec / p2.summary.firstHalfSec, 1.1644 / 1.0556, 0.01));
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

test('stop model: racer < typical < relaxed, later stations longer, types and overrides', () => {
  const plans = ['racer', 'typical', 'relaxed'].map(stopProfile => planRace(prenn, { targetSec: 9 * 3600, stopProfile }));
  assert.ok(plans[0].summary.stopsSec < plans[1].summary.stopsSec && plans[1].summary.stopsSec < plans[2].summary.stopsSec);
  plans.forEach(p => assert.ok(near(p.summary.finishSec, 9 * 3600, 0.5), 'still hits the target'));
  const a = plans[1].aid;
  assert.ok(a[a.length - 1].stopSec > a[0].stopSec, 'later stops are longer');
  assert.equal(stopSecFor('typical', 'aid', 0), STOP_PROFILES.typical.aid * 60);
  const p = planRace(prenn, { targetSec: 9 * 3600, stationTypes: { 'CP C2': 'major', 'CP L1': 'water' }, stopMinutes: { CP15: 10 } });
  const by = Object.fromEntries(p.aid.map(w => [w.name, w]));
  assert.equal(by['CP C2'].type, 'major');
  assert.ok(by['CP C2'].stopSec > by['CP C1'].stopSec && by['CP L1'].stopSec < by['CP C1'].stopSec);
  assert.equal(by.CP15.stopSec, 600);
  assert.equal(p.legs.find(l => l.to === 'CP15').stopSec, 600);
  // legacy fixed stop
  assert.equal(planRace(prenn, { targetSec: 9 * 3600, stopSec: 120 }).summary.stopsSec, 720);
});

test('fatigue is halved uphill and plateaus after 90 % of the course', () => {
  const p = planRace(prenn, { targetSec: 9 * 3600, fatigue: 0.2 });
  const late = p.bins.filter(b => b.startM > 0.92 * p.bins.at(-1).endM);
  late.forEach(b => assert.ok(near(b.fat, b.grade >= 2.5 ? 1.1 : 1.2, 1e-9)));
});

test('run/hike depends on speed: hike when slower than brisk walking', () => {
  assert.equal(modeFor(8, 3), 'mixed');
  assert.equal(modeFor(8, 1.2), 'hike');
  assert.equal(modeFor(16, 4), 'hike');
  assert.equal(modeForGrade(8), 'mixed');
  const fast = planRace(prenn, { targetSec: 5 * 3600 }), slow = planRace(prenn, { targetSec: 12 * 3600 });
  assert.ok(slow.summary.modeShare.hike > fast.summary.modeShare.hike);
});

test('time limit: margin, and warnings when tight or over', () => {
  const ok = planRace(prenn, { targetSec: 9 * 3600, timeLimitSec: 18 * 3600 });
  assert.ok(near(ok.summary.limitMarginSec, 9 * 3600, 0.5));
  assert.ok(!ok.advice.some(a => a.kind === 'feasibility' && /limit|giới hạn/.test(a.text)));
  const tight = planRace(prenn, { targetSec: 17.8 * 3600, timeLimitSec: 18 * 3600, lang: 'en' });
  assert.ok(tight.advice.some(a => a.kind === 'feasibility' && /inside the 18:00 limit/.test(a.text)));
  const over = planRace(prenn, { targetSec: 18.5 * 3600, timeLimitSec: 18 * 3600, lang: 'en' });
  assert.ok(over.advice.some(a => /exceeds the 18:00 time limit/.test(a.text)));
});
