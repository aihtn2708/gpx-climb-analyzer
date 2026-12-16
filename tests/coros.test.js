// COROS-style features: runner type, split strategy, locked legs, daylight, weather per leg, race-day re-projection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseGPX, analyze, planRace, planRecord, toRaceCardHTML, projectFromCheckpoint, elapsedFromClock, FINISH_KEY,
  sunTimes, guessUtcOffset, fmtMinutes, fetchLegWeather, weatherSource, adviseRace,
} from '../src/core/index.js';
import { near } from './helpers.js';

const r = analyze(parseGPX(fs.readFileSync('samples/55km-prenn-trail-summit-2026.gpx', 'utf8')));
const T = 9 * 3600;
const climbSec = (p) => p.climbs.find(c => c.startKm > 18 && c.startKm < 20).sec;

test('runner type: climber spends less on climbs, more on flats, same finish', () => {
  const [cons, bal, push] = [-1, 0, 1].map(climbEffort => planRace(r, { targetSec: T, climbEffort }));
  for (const p of [cons, bal, push]) assert.ok(near(p.summary.finishSec, T, 1));
  assert.ok(climbSec(push) < climbSec(bal) && climbSec(bal) < climbSec(cons));
  assert.ok(push.summary.flatPaceSec > bal.summary.flatPaceSec && bal.summary.flatPaceSec > cons.summary.flatPaceSec);
});

test('split strategy: negative fatigue gives a faster second half than positive fatigue', () => {
  const neg = planRace(r, { targetSec: T, fatigue: -0.05 }), pos = planRace(r, { targetSec: T, fatigue: 0.2 });
  assert.ok(neg.summary.secondHalfSec < pos.summary.secondHalfSec);
  assert.ok(near(neg.summary.finishSec, T, 1));
});

test('locked leg times are kept exactly and the rest rebalances to the target', () => {
  const p = planRace(r, { targetSec: T, legTimes: { 'CP C2': 70 * 60, [FINISH_KEY]: 90 * 60 } });
  const c2 = p.legs.find(l => l.key === 'CP C2'), fin = p.legs.find(l => l.key === FINISH_KEY);
  assert.ok(near(c2.movingSec, 4200, 1) && c2.locked);
  assert.ok(near(fin.movingSec, 5400, 1) && fin.locked);
  assert.ok(near(p.summary.finishSec, T, 1));
  assert.throws(() => planRace(r, { targetSec: 3600, legTimes: { 'CP C2': 3 * 3600 } }), /Locked legs/);
});

test('race day: arriving late re-projects the remaining stations proportionally', () => {
  const p = planRace(r, { targetSec: T, timeLimitSec: 18 * 3600 });
  const c2 = p.legs.find(l => l.key === 'CP C2');
  const late = c2.arriveSec + 15 * 60;
  const pr = projectFromCheckpoint(p, 'CP C2', late);
  assert.equal(pr.deltaSec, 15 * 60);
  assert.ok(pr.ratio > 1);
  assert.ok(pr.finishSec > p.summary.finishSec + 15 * 60);       // slower pace continues → more than +15 min
  assert.equal(pr.rows.at(-1).key, FINISH_KEY);
  assert.equal(elapsedFromClock('05:00', '08:25'), 3 * 3600 + 25 * 60);
  assert.equal(elapsedFromClock('22:00', '01:30'), 3.5 * 3600); // past midnight
});

test('daylight: NOAA sun times and headlamp sections', () => {
  const s = sunTimes(51.5, -0.13, '2026-06-21', 1);                   // London, midsummer (BST)
  assert.ok(Math.abs(s.sunrise - (4 * 60 + 43)) <= 2 && Math.abs(s.sunset - (21 * 60 + 21)) <= 2);
  assert.equal(guessUtcOffset(108.4), 7);
  assert.equal(fmtMinutes(65), '01:05');
  const p = planRace(r, { targetSec: T, date: '2027-01-24' });
  assert.equal(p.daylight.utcOffset, 7);
  assert.equal(p.daylight.dark[0].fromKm, 0);
  assert.ok(p.daylight.dark[0].toKm > 3 && p.daylight.dark[0].toKm < 6);
  assert.ok(adviseRace(r, p).some(a => /đèn đầu/.test(a.text)));
  const rec = planRecord(r, p);
  assert.ok(rec.daylight.dark.length >= 1);
  assert.match(toRaceCardHTML(r, p, rec, { size: 'a6' }), /đèn đầu km 0\.0/);
});

test('weather: source choice and per-station mapping from Open-Meteo', async () => {
  assert.equal(weatherSource('2026-12-20', '2026-12-16').kind, 'forecast');
  assert.equal(weatherSource('2026-01-24', '2026-12-16').kind, 'recorded');
  const ly = weatherSource('2027-06-01', '2026-12-16');
  assert.equal(ly.kind, 'last-year'); assert.equal(ly.date, '2026-06-01');

  const p0 = planRace(r, { targetSec: T, date: '2026-12-20' });
  let url = '';
  const fakeFetch = async (u) => {
    url = u;
    const n = new URL(u).searchParams.get('latitude').split(',').length;
    const loc = () => ({
      utc_offset_seconds: 25200,
      hourly: {
        time: Array.from({ length: 48 }, (_, h) => `2026-12-20T${String(h % 24).padStart(2, '0')}:00`),
        temperature_2m: Array.from({ length: 48 }, (_, h) => 10 + (h % 24)),        // temp = 10 + hour
        apparent_temperature: Array.from({ length: 48 }, (_, h) => 10 + (h % 24)),
        precipitation_probability: Array(48).fill(70), precipitation: Array(48).fill(0), wind_speed_10m: Array(48).fill(5),
      },
    });
    return { ok: true, status: 200, json: async () => Array.from({ length: n }, loc) };
  };
  const w = await fetchLegWeather(r, p0, { fetch: fakeFetch, today: '2026-12-16' });
  assert.match(url, /api\.open-meteo\.com\/v1\/forecast/);
  assert.equal(w.source, 'forecast');
  assert.equal(w.points[0].key, '__start');
  assert.equal(w.points[0].tempC, 15);                     // 05:00 start → 10 + 5
  const p = planRace(r, { targetSec: T, date: '2026-12-20', weather: w.points, weatherMeta: { kind: w.source, date: w.date } });
  assert.ok(p.legs.every(l => l.weather));
  assert.ok(adviseRace(r, p).some(a => /mưa/.test(a.text)));  // 70 % rain chance → rain advice
});
