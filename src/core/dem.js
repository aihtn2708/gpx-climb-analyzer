/**
 * Elevation from a DEM via Open-Meteo's free Elevation API
 * (Copernicus GLO-90, ~90 m resolution).
 *
 * Open-Meteo counts EVERY COORDINATE as one API call, and the free tier allows
 * 600 calls/minute, 5,000/hour and 10,000/day per IP. So this module:
 *   - samples at most `maxPoints` points (default 500), never closer than the
 *     DEM's own 90 m resolution — denser sampling adds calls, not detail;
 *   - paces requests so no more than 600 coordinates go out per rolling minute,
 *     across repeated runs too;
 *   - on HTTP 429 reads Open-Meteo's reason: a per-minute limit is waited out
 *     (countdown via onWait) and retried; hourly/daily limits fail fast with a
 *     DemRateLimitError;
 *   - caches results (localStorage in the browser, memory elsewhere), so
 *     re-analysing or clicking again costs no calls.
 */
import { buildTrack, resample } from './profile.js';

const API = 'https://api.open-meteo.com/v1/elevation';

export const DEM_LIMITS = Object.freeze({
  perRequest: 100,    // max coordinates in one request
  perMinute: 600,     // free tier: calls (= coordinates) per minute
  perHour: 5000,
  perDay: 10000,
  resolutionM: 90,    // Copernicus GLO-90
});

/** Thrown when Open-Meteo's rate limit stops the download. */
export class DemRateLimitError extends Error {
  /** @param {string} message @param {'minute'|'hour'|'day'} scope */
  constructor(message, scope) {
    super(message);
    this.name = 'DemRateLimitError';
    this.scope = scope;
  }
}

/** Sample spacing (m) for a course of `totalM` metres: ≤ maxPoints points, ≥ DEM resolution apart. */
export function demSpacing(totalM, maxPoints = 500, minSpacingM = DEM_LIMITS.resolutionM) {
  return Math.max(minSpacingM, totalM / Math.max(1, maxPoints - 1));
}

// ------------------------------------------------------------------ pacing
// Rolling log of coordinates sent in the last minute (shared by all runs in this page).
const sentLog = [];
const MINUTE = 60_000;

function sentInLastMinute(now) {
  while (sentLog.length && now - sentLog[0].t >= MINUTE) sentLog.shift();
  return sentLog.reduce((sum, e) => sum + e.n, 0);
}

/** Milliseconds to wait before `n` more coordinates fit under the per-minute limit. */
export function paceDelay(n, now = Date.now()) {
  let used = sentInLastMinute(now);
  if (used + n <= DEM_LIMITS.perMinute) return 0;
  for (const e of sentLog) {            // wait until enough old entries expire
    used -= e.n;
    if (used + n <= DEM_LIMITS.perMinute) return e.t + MINUTE - now;
  }
  return MINUTE;
}

/** Reset pacing state (for tests). */
export function _resetDemState() { sentLog.length = 0; memCache.clear(); }

// ------------------------------------------------------------------- cache
const memCache = new Map();
const CACHE_PREFIX = 'gca-dem:v1:';

function cacheKey(lat, lon, spacing) {
  // cheap fingerprint: count, spacing and a hash of the rounded coordinates
  let h = 2166136261;
  for (let i = 0; i < lat.length; i++) {
    h = Math.imul(h ^ Math.round(lat[i] * 1e5), 16777619);
    h = Math.imul(h ^ Math.round(lon[i] * 1e5), 16777619);
  }
  return `${CACHE_PREFIX}${lat.length}:${Math.round(spacing)}:${(h >>> 0).toString(36)}`;
}

function cacheGet(key) {
  if (memCache.has(key)) return memCache.get(key);
  try {
    const v = globalThis.localStorage && globalThis.localStorage.getItem(key);
    if (v) { const arr = JSON.parse(v); memCache.set(key, arr); return arr; }
  } catch { /* storage unavailable */ }
  return null;
}

function cacheSet(key, ele) {
  memCache.set(key, ele);
  try { globalThis.localStorage && globalThis.localStorage.setItem(key, JSON.stringify(ele)); } catch { /* quota / private mode */ }
}

// ------------------------------------------------------------------- fetch
function limitScope(reason) {
  if (/daily/i.test(reason)) return 'day';
  if (/hour/i.test(reason)) return 'hour';
  return 'minute';
}

async function countdown(ms, onWait, sleep) {
  for (let left = Math.ceil(ms / 1000); left > 0; left--) {
    if (onWait) onWait(left);
    await sleep(1000);
  }
  if (onWait) onWait(0);
}

async function fetchBatch(lat, lon, o) {
  const url = `${API}?latitude=${lat.join(',')}&longitude=${lon.join(',')}`;
  for (let attempt = 0; ; attempt++) {
    const wait = paceDelay(lat.length, o.now());
    if (wait > 0) await countdown(wait, o.onWait, o.sleep);
    sentLog.push({ t: o.now(), n: lat.length });

    const res = await o.fetch(url);
    if (res.ok) return (await res.json()).elevation;
    if (res.status !== 429) throw new Error('Elevation API error ' + res.status);

    let reason = '';
    try { reason = (await res.json()).reason || ''; } catch { /* no body */ }
    const scope = limitScope(reason);
    if (scope !== 'minute' || attempt >= o.maxRetries) {
      throw new DemRateLimitError(reason || 'Open-Meteo rate limit exceeded', scope);
    }
    // per-minute limit (possibly used up by an earlier run or another tab): wait it out
    const retryAfter = parseInt(res.headers && res.headers.get && res.headers.get('Retry-After'), 10);
    sentLog.length = 0;
    sentLog.push({ t: o.now(), n: DEM_LIMITS.perMinute });          // treat the minute as full
    await countdown((isFinite(retryAfter) ? retryAfter : 60) * 1000, o.onWait, o.sleep);
  }
}

/**
 * Replace a course's elevation with DEM values.
 * @param {{lat:number, lon:number}[]} points
 * @param {object} [opts]
 * @param {number} [opts.maxPoints=500]             upper bound on coordinates (= API calls) per course
 * @param {(fraction:number) => void} [opts.onProgress]
 * @param {(secondsLeft:number) => void} [opts.onWait] called each second while waiting for the rate limit
 * @param {number} [opts.maxRetries=2]               retries after a per-minute 429
 * @param {typeof fetch} [opts.fetch]                injectable for tests
 * @param {(ms:number) => Promise<void>} [opts.sleep]
 * @param {() => number} [opts.now]
 * @returns {Promise<{points: {lat:number, lon:number, ele:number}[], spacingM:number, calls:number, cached:boolean}>}
 */
export async function fetchDemElevation(points, opts = {}) {
  const o = {
    maxPoints: 500,
    maxRetries: 2,
    fetch: (...a) => globalThis.fetch(...a),
    sleep: (ms) => new Promise(r => setTimeout(r, ms)),
    now: () => Date.now(),
    ...opts,
  };
  const track = buildTrack(points.map(p => ({ lat: p.lat, lon: p.lon, ele: 0 })));
  const spacingM = demSpacing(track[track.length - 1].d, o.maxPoints);
  const prof = resample(track, spacingM);
  const n = prof.lat.length;
  // resample() may add the end point: keep it, it is at most maxPoints + 1
  const key = cacheKey(prof.lat, prof.lon, spacingM);
  const toPoints = (ele) => Array.from({ length: n }, (_, i) => ({ lat: prof.lat[i], lon: prof.lon[i], ele: ele[i] }));

  const cached = cacheGet(key);
  if (cached && cached.length === n) {
    if (o.onProgress) o.onProgress(1);
    return { points: toPoints(cached), spacingM, calls: 0, cached: true };
  }

  const ele = new Array(n);
  for (let k = 0; k < n; k += DEM_LIMITS.perRequest) {
    const idx = [];
    for (let i = k; i < Math.min(n, k + DEM_LIMITS.perRequest); i++) idx.push(i);
    const batch = await fetchBatch(idx.map(i => prof.lat[i].toFixed(5)), idx.map(i => prof.lon[i].toFixed(5)), o);
    idx.forEach((i, j) => { ele[i] = batch[j]; });
    if (o.onProgress) o.onProgress(Math.min(1, (k + idx.length) / n));
  }
  cacheSet(key, ele);
  return { points: toPoints(ele), spacingM, calls: n, cached: false };
}
