/**
 * Climb / descent detection:
 *   1. zig-zag turning points with a hysteresis tolerance
 *   2. merge climbs separated by a small dip
 *   3. trim flat lead-in / run-out
 *   4. keep segments above the minimum gain and grade
 */
import { segmentStats } from './stats.js';

/**
 * Zig-zag (hysteresis) turning points: a reversal must exceed `tol` metres.
 * Returns alternating indices of lows/highs.
 */
export function turningPoints(e, tol) {
  const n = e.length;
  const tp = [0];
  let mn = 0, mx = 0, dir = 0, ext = 0;
  for (let i = 1; i < n; i++) {
    if (dir === 0) {
      if (e[i] > e[mx]) mx = i;
      if (e[i] < e[mn]) mn = i;
      if (e[mx] - e[mn] >= tol) {
        if (mn < mx) { if (mn !== 0) tp.push(mn); dir = 1; ext = mx; }
        else { if (mx !== 0) tp.push(mx); dir = -1; ext = mn; }
      }
    } else if (dir === 1) {
      if (e[i] >= e[ext]) ext = i;
      else if (e[ext] - e[i] >= tol) { tp.push(ext); dir = -1; ext = i; }
    } else {
      if (e[i] <= e[ext]) ext = i;
      else if (e[i] - e[ext] >= tol) { tp.push(ext); dir = 1; ext = i; }
    }
  }
  if (dir !== 0 && tp[tp.length - 1] !== ext) tp.push(ext);
  if (tp[tp.length - 1] !== n - 1) tp.push(n - 1);

  // Ensure strict alternation of direction
  const clean = [tp[0]];
  for (let k = 1; k < tp.length; k++) {
    if (clean.length >= 2) {
      const prev = clean[clean.length - 1], pp = clean[clean.length - 2];
      const d1 = Math.sign(e[prev] - e[pp]), d2 = Math.sign(e[tp[k]] - e[prev]);
      if (d1 === d2 || d2 === 0) { clean[clean.length - 1] = tp[k]; continue; }
    }
    clean.push(tp[k]);
  }
  return clean;
}

/** Rising legs between consecutive turning points of signed profile `s`. */
function risingLegs(s, tp) {
  const legs = [];
  for (let k = 0; k < tp.length - 1; k++) {
    if (s[tp[k + 1]] > s[tp[k]]) legs.push({ i0: tp[k], i1: tp[k + 1] });
  }
  return legs;
}

/** Repeatedly merge neighbouring legs separated by a small, short dip. */
export function mergeLegs(s, legs, step, { tol, mergeRatio }) {
  let merged = true;
  while (merged && legs.length > 1) {
    merged = false;
    const out = [legs[0]];
    for (let k = 1; k < legs.length; k++) {
      const A = out[out.length - 1], B = legs[k];
      const gainA = s[A.i1] - s[A.i0], gainB = s[B.i1] - s[B.i0];
      const dip = s[A.i1] - s[B.i0];
      const gapM = (B.i0 - A.i1) * step;
      const lenA = (A.i1 - A.i0) * step, lenB = (B.i1 - B.i0) * step;
      const okDip = dip <= Math.max(tol, mergeRatio * Math.min(gainA, gainB));
      const okGap = gapM <= 0.5 * Math.min(lenA, lenB) + 300;
      if (s[B.i1] > s[A.i1] && s[B.i0] > s[A.i0] && okDip && okGap) {
        out[out.length - 1] = { i0: A.i0, i1: B.i1 };
        merged = true;
      } else out.push(B);
    }
    legs = out;
  }
  return legs;
}

/**
 * Trim a leg's flat ends (mutates and returns it):
 *  - drop the first/last `trimM` metres of elevation change, then
 *  - end where further climbing averages < `tailGrade` (argmax of e − c·d) and
 *    start where the lead-in before it averages < `tailGrade` (argmin of e − c·d).
 * Looks at whole tails, so it is robust to GPS noise.
 */
export function trimLeg(s, leg, step, { trimM, tailGrade }) {
  const lo = s[leg.i0], hi = s[leg.i1];
  let a = leg.i0;
  while (a < leg.i1 && s[a + 1] <= lo + trimM) a++;
  let b = leg.i1;
  while (b > a && s[b - 1] >= hi - trimM) b--;

  const c = tailGrade / 100 * step;
  let bestB = b, bestBv = -Infinity, bestA = a, bestAv = Infinity;
  for (let i = a; i <= b; i++) {
    const v = s[i] - c * i;
    if (v > bestBv) { bestBv = v; bestB = i; }
    if (v < bestAv) { bestAv = v; bestA = i; }
  }
  if (bestB > bestA) { a = bestA; b = bestB; }
  if (b > a) { leg.i0 = a; leg.i1 = b; }
  return leg;
}

/**
 * Detect climbs (sign = +1) or descents (sign = −1).
 * @returns {import('./stats.js').Segment[]}
 */
export function detectSegments(profile, e, sign, opts) {
  const s = sign > 0 ? e : e.map(v => -v);
  const legs = mergeLegs(s, risingLegs(s, turningPoints(s, opts.tol)), profile.step, opts)
    .map(leg => trimLeg(s, leg, profile.step, opts));

  const type = sign > 0 ? 'climb' : 'descent';
  return legs
    .map(L => Object.assign(segmentStats(profile, e, L.i0, L.i1), { type }))
    .filter(st => st.gainAbs >= opts.minGain && Math.abs(st.avgGrade) >= opts.minGrade);
}

/** Assign rank 1..n by descending FIETS index (mutates). */
export function rankByFiets(segments) {
  segments.slice().sort((a, b) => b.fiets - a.fiets).forEach((s, k) => { s.rank = k + 1; });
  return segments;
}
