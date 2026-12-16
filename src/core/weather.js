/**
 * Weather per leg at the planned time, from Open-Meteo (free, no key).
 *   - race within the next 16 days → forecast
 *   - race date in the past        → recorded weather for that day (archive)
 *   - further ahead                → the same date last year (archive), as a typical guide
 * One location per aid station (+ start), i.e. ~8 calls of Open-Meteo's free quota.
 */
import { FINISH_KEY } from './strategy.js';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const HOURLY = {
  forecast: 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,wind_speed_10m',
  archive: 'temperature_2m,apparent_temperature,precipitation,wind_speed_10m',   // no probability in recorded data
};
const FORECAST_DAYS = 16;

const addDays = (dateStr, n) => {
  const d = new Date(dateStr + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Which source to use for a race date, relative to `today` ('YYYY-MM-DD'). */
export function weatherSource(dateStr, today = new Date().toISOString().slice(0, 10)) {
  const days = Math.round((Date.parse(dateStr) - Date.parse(today)) / 86400000);
  if (days < 0) return { kind: 'recorded', date: dateStr };
  if (days <= FORECAST_DAYS - 1) return { kind: 'forecast', date: dateStr };
  const y = +dateStr.slice(0, 4) - 1;
  return { kind: 'last-year', date: `${y}${dateStr.slice(4)}` };
}

/**
 * Fetch weather for every station of a plan at its planned arrival (start: start time).
 * @param {import('./analyze.js').Analysis} analysis
 * @param {object} plan  planRace() result (options.date required)
 * @param {{fetch?: typeof fetch, today?: string}} [opts]
 * @returns {Promise<{source:string, date:string, utcOffset:number, points:object[]}>}
 */
export async function fetchLegWeather(analysis, plan, opts = {}) {
  const date = plan.options.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new Error('Race date (YYYY-MM-DD) is required for weather');
  const doFetch = opts.fetch || ((...a) => globalThis.fetch(...a));
  const src = weatherSource(date, opts.today);
  const prof = analysis.profile;
  const at = (km) => { const i = Math.max(0, Math.min(prof.lat.length - 1, Math.round(km * 1000 / prof.step))); return [prof.lat[i], prof.lon[i]]; };
  const stations = [{ key: '__start', name: plan.legs[0].from, km: 0, sec: 0 },
    ...plan.legs.map(l => ({ key: l.key, name: l.to, km: l.endKm, sec: l.arriveSec }))];
  const coords = stations.map(s => at(s.km));
  const lastDay = addDays(src.date, Math.ceil(plan.summary.finishSec / 86400 + 0.5));
  const q = `latitude=${coords.map(c => c[0].toFixed(4)).join(',')}&longitude=${coords.map(c => c[1].toFixed(4)).join(',')}` +
    `&hourly=${src.kind === 'forecast' ? HOURLY.forecast : HOURLY.archive}&timezone=auto&start_date=${src.date}&end_date=${lastDay}`;
  const res = await doFetch(`${src.kind === 'forecast' ? FORECAST : ARCHIVE}?${q}`);
  if (!res.ok) throw new Error('Weather API error ' + res.status);
  let data = await res.json();
  if (!Array.isArray(data)) data = [data];                    // one location → object, several → array

  const [h, m] = plan.options.startTime.split(':').map(Number);
  const points = stations.map((s, j) => {
    const d = data[j] || data[0], H = d.hourly;
    // planned local time → index into the hourly series (which starts at src.date 00:00 local)
    const idx = Math.max(0, Math.min(H.time.length - 1, Math.round((h * 60 + m + s.sec / 60) / 60)));
    const pick = (k) => (H[k] ? H[k][idx] : null);
    return {
      key: s.key, name: s.name, km: s.km, time: H.time[idx],
      tempC: pick('temperature_2m'), apparentC: pick('apparent_temperature'),
      precipProb: pick('precipitation_probability'), precipMm: pick('precipitation'), windKmh: pick('wind_speed_10m'),
    };
  });
  return { source: src.kind, date: src.date, utcOffset: (data[0].utc_offset_seconds || 0) / 3600, points };
}

/** Summarise weather points for advice: extremes and where they happen. */
export function weatherSummary(points) {
  if (!points || !points.length) return null;
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  const by = (k, f) => points.filter(p => num(p[k]) !== null).reduce((a, p) => (a === null || f(p[k], a[k]) ? p : a), null);
  return {
    hottest: by('apparentC', (x, y) => x > y), coldest: by('tempC', (x, y) => x < y),
    wettest: by('precipProb', (x, y) => x > y), windiest: by('windKmh', (x, y) => x > y),
  };
}

export { FINISH_KEY };
