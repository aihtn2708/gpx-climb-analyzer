/** Number formatting for the UI. */

export const fmt = (v, d = 0) =>
  (v === null || v === undefined || !isFinite(v)) ? '–' : Number(v).toFixed(d);

export const pct = (v, d = 0) => (v === null || v === undefined ? '–' : fmt(Math.abs(v), d) + '%');

export const typeLabel = (seg) => (seg.type === 'climb' ? 'Leo' : 'Đổ');

/** One-line description used in the dropdown and map tooltips. */
export const segmentLine = (s) =>
  `${typeLabel(s)} #${s.rank} · km ${fmt(s.startKm, 2)}–${fmt(s.endKm, 2)} · ${fmt(s.gainAbs)} m · ${fmt(Math.abs(s.avgGrade), 1)}%`;
