// DEM download against a fake Open-Meteo that enforces the real free-tier rules:
// every coordinate = 1 call; 600 calls per rolling minute; JSON {reason} on 429.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fetchDemElevation, demSpacing, paceDelay, DemRateLimitError, _resetDemState } from '../src/core/dem.js';
import { synthPoints } from './helpers.js';

function fakeOpenMeteo({ perMinute = 600, daily = Infinity, preUsed = 0, preUsedDay = 0 } = {}) {
  const clock = { t: 0 };
  const log = preUsed ? [{ t: 0, n: preUsed }] : [];
  let dayUsed = preUsed + preUsedDay;
  const stats = { requests: 0, coords: 0, rejected: 0, maxPerMinute: 0 };
  const json = (status, body) => ({ ok: status === 200, status, headers: { get: () => null }, json: async () => body });
  const fetch = async (url) => {
    const q = new URL(url).searchParams;
    const lat = q.get('latitude').split(','), n = lat.length;
    stats.requests++;
    const used = log.filter(e => clock.t - e.t < 60_000).reduce((s, e) => s + e.n, 0);
    if (dayUsed + n > daily) { stats.rejected++; return json(429, { error: true, reason: 'Daily API request limit exceeded. Please try again tomorrow.' }); }
    if (used + n > perMinute) { stats.rejected++; return json(429, { error: true, reason: 'Minutely API request limit exceeded. Please try again in one minute.' }); }
    log.push({ t: clock.t, n }); dayUsed += n;
    stats.coords += n;
    stats.maxPerMinute = Math.max(stats.maxPerMinute, used + n);
    return json(200, { elevation: lat.map(v => Math.round(+v * 1000) % 1000) });
  };
  const sleep = async (ms) => { clock.t += ms; };
  return { fetch, sleep, now: () => clock.t, stats, clock };
}

const course52km = synthPoints(52_350, m => 1000 + m * 0.01, 25);
beforeEach(() => _resetDemState());

test('spacing: ≤ 500 points and never denser than the 90 m DEM', () => {
  assert.equal(Math.round(demSpacing(52_350)), 105);      // Prenn-sized course
  assert.equal(demSpacing(5_000), 90);                      // short course: DEM resolution
});

test('52 km course: ≈ 500 calls instead of ≈ 1,050, no 429, under 600/min', async () => {
  const api = fakeOpenMeteo();
  const r = await fetchDemElevation(course52km, api);
  assert.ok(r.points.length <= 501, `points ${r.points.length}`);
  assert.equal(r.calls, r.points.length);
  assert.equal(api.stats.rejected, 0);
  assert.ok(api.stats.maxPerMinute <= 600);
  assert.ok(r.points.every(p => Number.isFinite(p.ele)));
});

test('second run on the same course is served from cache (0 calls)', async () => {
  const api = fakeOpenMeteo();
  await fetchDemElevation(course52km, api);
  const before = api.stats.requests;
  const r = await fetchDemElevation(course52km, api);
  assert.equal(r.cached, true);
  assert.equal(r.calls, 0);
  assert.equal(api.stats.requests, before);
});

test('two different courses back to back are paced under 600/min', async () => {
  const api = fakeOpenMeteo();
  const waits = [];
  await fetchDemElevation(course52km, api);
  const other = synthPoints(52_350, m => 500 + m * 0.02, 25).map(p => ({ ...p, lon: p.lon + 0.01 }));
  await fetchDemElevation(other, { ...api, onWait: s => waits.push(s) });
  assert.equal(api.stats.rejected, 0, 'pacing avoided every 429');
  assert.ok(api.stats.maxPerMinute <= 600);
  assert.ok(waits.length > 0, 'user saw a countdown');
});

test('minute already used up elsewhere (other tab / earlier session): waits 60 s and succeeds', async () => {
  const api = fakeOpenMeteo({ preUsed: 600 });
  const waits = [];
  const r = await fetchDemElevation(course52km, { ...api, onWait: s => waits.push(s) });
  assert.equal(api.stats.rejected, 1);
  assert.equal(r.points.length > 0, true);
  assert.equal(Math.max(...waits), 60);
});

test('daily limit: fails fast with scope "day" (no pointless retries)', async () => {
  const api = fakeOpenMeteo({ daily: 10_000, preUsedDay: 9_900 });
  await assert.rejects(fetchDemElevation(course52km, api),
    (e) => e instanceof DemRateLimitError && e.scope === 'day');
  assert.equal(api.stats.rejected, 1);
});

test('paceDelay: 0 when under the limit', () => {
  assert.equal(paceDelay(100, 0), 0);
});
