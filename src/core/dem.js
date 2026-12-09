/**
 * Elevation from a DEM via Open-Meteo's free API
 * (Copernicus GLO-90, ~90 m; max 100 coordinates per request).
 */
import { buildTrack, resample } from './profile.js';

const API = 'https://api.open-meteo.com/v1/elevation';
const BATCH = 100;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function fetchBatch(lat, lon) {
  const url = `${API}?latitude=${lat.join(',')}&longitude=${lon.join(',')}`;
  for (let tries = 0; ; tries++) {
    const res = await fetch(url);
    if (res.status === 429 && tries < 4) { await sleep(1500 * (tries + 1)); continue; }
    if (!res.ok) throw new Error('Elevation API error ' + res.status);
    return (await res.json()).elevation;
  }
}

/**
 * Sample the course every `sampleM` metres and return new points with DEM elevation.
 * @param {{lat:number, lon:number}[]} points
 * @param {number} [sampleM=50]
 * @param {(fraction:number) => void} [onProgress]
 */
export async function fetchDemElevation(points, sampleM = 50, onProgress) {
  const pts = buildTrack(points.map(p => ({ lat: p.lat, lon: p.lon, ele: 0 })));
  const prof = resample(pts, sampleM);
  const n = prof.lat.length;
  const out = [];
  for (let k = 0; k < n; k += BATCH) {
    const idx = [];
    for (let i = k; i < Math.min(n, k + BATCH); i++) idx.push(i);
    const ele = await fetchBatch(idx.map(i => prof.lat[i].toFixed(6)), idx.map(i => prof.lon[i].toFixed(6)));
    idx.forEach((i, j) => out.push({ lat: prof.lat[i], lon: prof.lon[i], ele: ele[j] }));
    if (onProgress) onProgress(Math.min(1, (k + BATCH) / n));
  }
  return out;
}
