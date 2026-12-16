/**
 * Daylight: sunrise / sunset and civil twilight (NOAA solar equations), and the
 * parts of a race plan run in the dark — where you need a headlamp.
 * Pure and offline: needs only the date, the location and the UTC offset.
 */

const rad = (d) => d * Math.PI / 180, deg = (r) => r * 180 / Math.PI;

/** Guess a UTC offset (hours) from longitude, e.g. 108.4°E → +7. Editable in the UI. */
export const guessUtcOffset = (lon) => Math.round(lon / 15);

/**
 * Sun times for `dateStr` ('YYYY-MM-DD') at lat/lon, in minutes after local midnight.
 * @returns {{dawn:number|null, sunrise:number|null, sunset:number|null, dusk:number|null}}
 *   dawn/dusk = civil twilight (sun 6° below the horizon): light enough to run without a lamp.
 */
export function sunTimes(lat, lon, dateStr, utcOffsetH) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const N = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);    // day of year
  const g = 2 * Math.PI / 365 * (N - 1);                                             // fractional year (noon approx.)
  const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const at = (zenithDeg) => {
    const c = Math.cos(rad(zenithDeg)) / (Math.cos(rad(lat)) * Math.cos(decl)) - Math.tan(rad(lat)) * Math.tan(decl);
    if (c < -1 || c > 1) return null;                                                // polar day / night
    const ha = deg(Math.acos(c));
    const toLocal = (utcMin) => ((utcMin + utcOffsetH * 60) % 1440 + 1440) % 1440;
    return { rise: toLocal(720 - 4 * (lon + ha) - eqtime), set: toLocal(720 - 4 * (lon - ha) - eqtime) };
  };
  const sun = at(90.833), civil = at(96);
  return { dawn: civil && civil.rise, sunrise: sun && sun.rise, sunset: sun && sun.set, dusk: civil && civil.set };
}

export const fmtMinutes = (min) =>
  min == null ? '–' : `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(Math.round(min % 60)).padStart(2, '0')}`.replace(/:60$/, ':59');

/**
 * Dark sections of a plan (between civil dusk and dawn), as course km ranges.
 * @param {object} plan     planRace() result (needs kmAtElapsed, options.startTime)
 * @param {{dawn:number, dusk:number}} sun  minutes after local midnight
 * @returns {{fromKm:number, toKm:number, fromClock:string, toClock:string}[]}
 */
export function darkSections(plan, sun) {
  if (sun.dawn == null || sun.dusk == null) return [];
  const [h, m] = plan.options.startTime.split(':').map(Number);
  const start = h * 60 + m, total = plan.summary.finishSec / 60;
  const out = [];
  // walk the race minute by minute (cheap: ≤ a few thousand steps) and collect dark runs
  let runStart = null;
  for (let t = 0; t <= total + 1; t += 1) {
    const clock = (start + Math.min(t, total)) % 1440;
    const dark = t <= total && (clock < sun.dawn || clock > sun.dusk);
    if (dark && runStart === null) runStart = Math.min(t, total);
    if ((!dark || t > total) && runStart !== null) {
      const end = Math.min(t, total);
      if (end - runStart >= 1) {
        out.push({
          fromKm: plan.kmAtElapsed(runStart * 60), toKm: plan.kmAtElapsed(end * 60),
          fromClock: fmtMinutes((start + runStart) % 1440), toClock: fmtMinutes((start + end) % 1440),
        });
      }
      runStart = null;
    }
  }
  return out;
}
