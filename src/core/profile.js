/** Turn raw GPX points into an evenly sampled, smoothed elevation profile. */
import { haversine } from './geo.js';

/**
 * @typedef {object} Profile
 * @property {Float64Array} lat
 * @property {Float64Array} lon
 * @property {Float64Array} ele        resampled raw elevation
 * @property {Float64Array} eleSmooth  smoothed elevation (used by all analysis)
 * @property {Float64Array} dist       distance from start (m)
 * @property {number} step             grid spacing (m)
 * @property {number} total            total distance (m)
 */

/** Cumulative distance along raw points; drops zero-length duplicates. */
export function buildTrack(points) {
  const pts = [];
  let d = 0;
  for (const p of points) {
    if (pts.length) {
      const q = pts[pts.length - 1];
      const step = haversine(q.lat, q.lon, p.lat, p.lon);
      if (step < 0.01) { if (q.ele === null && p.ele !== null) q.ele = p.ele; continue; }
      d += step;
    }
    pts.push({ lat: p.lat, lon: p.lon, ele: p.ele, d });
  }
  return pts;
}

const hasEle = (p) => p.ele !== null && isFinite(p.ele);

/** Fill missing elevations by linear interpolation along distance. Returns false if none are known. */
export function fillElevation(pts) {
  const known = pts.filter(hasEle);
  if (known.length === 0) return false;
  let k = 0;
  for (const p of pts) {
    if (hasEle(p)) continue;
    while (k < known.length - 1 && known[k + 1].d < p.d) k++;
    const a = known[k], b = known[Math.min(k + 1, known.length - 1)];
    if (p.d <= a.d || a === b) p.ele = a.ele;
    else if (p.d >= b.d) p.ele = b.ele;
    else p.ele = a.ele + (b.ele - a.ele) * (p.d - a.d) / (b.d - a.d);
  }
  return true;
}

/** Resample the track onto an even distance grid of `step` metres. */
export function resample(pts, step) {
  const total = pts[pts.length - 1].d;
  const n = Math.max(2, Math.floor(total / step) + 1);
  const lat = new Float64Array(n), lon = new Float64Array(n), ele = new Float64Array(n), dist = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = Math.min(i * step, total);
    while (j < pts.length - 2 && pts[j + 1].d < s) j++;
    const a = pts[j], b = pts[j + 1];
    const t = b.d > a.d ? Math.min(1, Math.max(0, (s - a.d) / (b.d - a.d))) : 0;
    lat[i] = a.lat + (b.lat - a.lat) * t;
    lon[i] = a.lon + (b.lon - a.lon) * t;
    ele[i] = a.ele + (b.ele - a.ele) * t;
    dist[i] = s;
  }
  return { lat, lon, ele, dist, step, total };
}

/** Centered moving average over `windowM` metres, using prefix sums. */
export function smooth(arr, windowM, step) {
  const half = Math.max(0, Math.round(windowM / step / 2));
  if (half === 0) return Float64Array.from(arr);
  const n = arr.length, pre = new Float64Array(n + 1), out = new Float64Array(n);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + arr[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half), b = Math.min(n - 1, i + half);
    out[i] = (pre[b + 1] - pre[a]) / (b - a + 1);
  }
  return out;
}

/**
 * Full pipeline: points → evenly sampled, smoothed profile.
 * @returns {{profile: Profile, hasElevation: boolean}}
 */
export function buildProfile(points, { step, smoothM }) {
  const pts = buildTrack(points);
  if (pts.length < 2) throw new Error('Track is too short');
  const hasElevation = fillElevation(pts);
  if (!hasElevation) pts.forEach(p => { p.ele = 0; });
  const profile = resample(pts, step);
  profile.eleSmooth = smooth(profile.ele, smoothM, step);
  return { profile, hasElevation };
}

/** Total ascent/descent and elevation range of an elevation array. */
export function elevationSummary(e) {
  let ascent = 0, descent = 0, maxEle = -Infinity, minEle = Infinity;
  for (let i = 0; i < e.length; i++) {
    if (i) { const d = e[i] - e[i - 1]; if (d > 0) ascent += d; else descent -= d; }
    if (e[i] > maxEle) maxEle = e[i];
    if (e[i] < minEle) minEle = e[i];
  }
  return { ascent, descent, maxEle, minEle };
}

/** Index on the profile grid closest to a distance in km. */
export const indexAtKm = (profile, km) =>
  Math.max(0, Math.min(profile.dist.length - 1, Math.round(km * 1000 / profile.step)));
