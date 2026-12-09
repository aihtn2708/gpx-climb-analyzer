/** Top-level analysis: GPX → profile, climbs, descents, checkpoints. */
import { buildProfile, elevationSummary } from './profile.js';
import { detectSegments, rankByFiets } from './segments.js';
import { projectWaypoints } from './waypoints.js';

export const DEFAULT_OPTIONS = Object.freeze({
  step: 10,          // resample grid (m)
  smoothM: 60,       // elevation smoothing window (m)
  tol: 10,           // hysteresis tolerance (m)
  minGain: 50,       // min elevation change for a segment (m)
  minGrade: 3,       // min average grade (%)
  mergeRatio: 0.2,   // merge climbs separated by a dip < 20% of the smaller gain
  tailGrade: 2,      // trim lead-in / run-out flatter than 2% on average
  trimM: 2,          // ignore the first/last 2 m of elevation change
});

/**
 * @typedef {object} Analysis
 * @property {string} name
 * @property {boolean} hasElevation
 * @property {import('./profile.js').Profile} profile
 * @property {number} totalKm
 * @property {number} ascent
 * @property {number} descent
 * @property {number} maxEle
 * @property {number} minEle
 * @property {import('./stats.js').Segment[]} climbs     in course order, each with .rank
 * @property {import('./stats.js').Segment[]} descents   in course order, each with .rank
 * @property {{name:string, km:number, offTrackM:number}[]} waypoints
 * @property {typeof DEFAULT_OPTIONS} options
 */

/**
 * @param {import('./gpx.js').Gpx} gpx
 * @param {Partial<typeof DEFAULT_OPTIONS>} [options]
 * @returns {Analysis}
 */
export function analyze(gpx, options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const { profile, hasElevation } = buildProfile(gpx.points, opts);
  const e = profile.eleSmooth;
  const detect = (sign) => (hasElevation ? rankByFiets(detectSegments(profile, e, sign, opts)) : []);

  return {
    name: gpx.name || '',
    hasElevation,
    profile,
    totalKm: profile.total / 1000,
    ...elevationSummary(e),
    climbs: detect(1),
    descents: detect(-1),
    waypoints: projectWaypoints(profile, gpx.waypoints),
    options: opts,
  };
}
