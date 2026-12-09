/** Snap GPX waypoints (checkpoints) onto the course. */
import { haversine } from './geo.js';

/**
 * @param {import('./profile.js').Profile} profile
 * @param {{lat:number, lon:number, name:string}[]} waypoints
 * @param {number} maxOffTrackM  waypoints further away are ignored (e.g. a 0,0 placeholder)
 * @returns {{name:string, km:number, offTrackM:number}[]} sorted by km
 */
export function projectWaypoints(profile, waypoints = [], maxOffTrackM = 300) {
  const { lat, lon, dist } = profile;
  const n = lat.length;
  const stride = Math.max(1, Math.floor(n / 4000));
  const out = [];
  for (const w of waypoints) {
    let best = Infinity, bi = 0;
    const test = (i) => { const d = haversine(w.lat, w.lon, lat[i], lon[i]); if (d < best) { best = d; bi = i; } };
    for (let i = 0; i < n; i += stride) test(i);                       // coarse
    const c = bi;
    for (let i = Math.max(0, c - stride); i < Math.min(n, c + stride + 1); i++) test(i); // refine
    if (best < maxOffTrackM) out.push({ name: w.name, km: dist[bi] / 1000, offTrackM: best });
  }
  return out.sort((a, b) => a.km - b.km);
}
