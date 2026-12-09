/** Statistics for a stretch of the profile. */

/**
 * @typedef {object} Window
 * @property {number} lengthM
 * @property {number} grade      %
 * @property {number} startKm
 * @property {number} endKm
 * @property {number} i0
 * @property {number} i1
 */

/**
 * Steepest sliding window of `winM` metres inside [i0,i1], in direction `sign`
 * (+1 climbing, -1 descending). Null if the stretch is shorter than the window.
 * @returns {Window|null}
 */
export function steepestWindow(profile, e, i0, i1, winM, sign) {
  const w = Math.round(winM / profile.step);
  if (i1 - i0 < w || w < 1) return null;
  let best = -Infinity, bi = i0;
  for (let i = i0; i + w <= i1; i++) {
    const g = sign * (e[i + w] - e[i]);
    if (g > best) { best = g; bi = i; }
  }
  const lengthM = w * profile.step;
  return {
    lengthM,
    grade: sign * best / lengthM * 100,
    startKm: profile.dist[bi] / 1000,
    endKm: profile.dist[bi + w] / 1000,
    i0: bi, i1: bi + w,
  };
}

/** Strava-style category from distance(m) × grade(%). */
export function climbCategory(score) {
  if (score >= 80000) return 'HC';
  if (score >= 64000) return 'Cat 1';
  if (score >= 32000) return 'Cat 2';
  if (score >= 16000) return 'Cat 3';
  if (score >= 8000) return 'Cat 4';
  return '—';
}

/** FIETS index (Dutch cycling magazine): H² / (D × 10), D in metres. */
export const fietsIndex = (gainM, lengthM) => gainM * gainM / (lengthM * 10);

/**
 * @typedef {object} Segment
 * @property {'climb'|'descent'} [type]
 * @property {number|null} [rank]
 * @property {number} i0
 * @property {number} i1
 * @property {number} startKm
 * @property {number} endKm
 * @property {number} lengthKm
 * @property {number} startEle
 * @property {number} endEle
 * @property {number} minEle
 * @property {number} maxEle
 * @property {number} gain     cumulative metres up inside the segment
 * @property {number} loss     cumulative metres down inside the segment
 * @property {number} net      endEle - startEle
 * @property {number} gainAbs  |net|
 * @property {number} avgGrade signed, %
 * @property {Window|null} max100
 * @property {Window|null} max500
 * @property {Window|null} max1k
 * @property {number} fiets
 * @property {number} catScore
 * @property {string} category
 */

/** @returns {Segment} */
export function segmentStats(profile, e, i0, i1) {
  const lengthM = profile.dist[i1] - profile.dist[i0];
  let up = 0, down = 0, maxE = -Infinity, minE = Infinity;
  for (let i = i0; i <= i1; i++) {
    if (i > i0) { const d = e[i] - e[i - 1]; if (d > 0) up += d; else down -= d; }
    if (e[i] > maxE) maxE = e[i];
    if (e[i] < minE) minE = e[i];
  }
  const net = e[i1] - e[i0];
  const sign = net >= 0 ? 1 : -1;
  const gainAbs = Math.abs(net);
  const avgGrade = net / lengthM * 100;
  const catScore = lengthM * Math.abs(avgGrade);
  return {
    i0, i1,
    startKm: profile.dist[i0] / 1000,
    endKm: profile.dist[i1] / 1000,
    lengthKm: lengthM / 1000,
    startEle: e[i0], endEle: e[i1], minEle: minE, maxEle: maxE,
    gain: up, loss: down, net, gainAbs,
    avgGrade,
    max100: steepestWindow(profile, e, i0, i1, 100, sign),
    max500: steepestWindow(profile, e, i0, i1, 500, sign),
    max1k: steepestWindow(profile, e, i0, i1, 1000, sign),
    fiets: fietsIndex(gainAbs, lengthM),
    catScore,
    category: climbCategory(catScore),
  };
}

/** Build a typed segment for an arbitrary km range (used for custom posters). */
export function segmentForRange(profile, fromKm, toKm) {
  const e = profile.eleSmooth;
  const i0 = Math.max(0, Math.round(fromKm * 1000 / profile.step));
  const i1 = Math.min(e.length - 1, Math.round(toKm * 1000 / profile.step));
  if (i1 - i0 < 3) return null;
  const s = segmentStats(profile, e, i0, i1);
  s.type = s.net >= 0 ? 'climb' : 'descent';
  s.rank = null;
  return s;
}
