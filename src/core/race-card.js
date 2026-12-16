/**
 * Pocket race card: a compact, printable, double-sided card to carry with the bib.
 *   front: course profile (SVG) with aid-station times + station table
 *   back:  fuel per leg, key climbs, short reminders, notes / SOS lines
 * Sizes: A6 (105×148 mm), A7 (74×105 mm), or front+back side by side on A4
 * with cut and fold lines. Pure string output (no DOM), black-on-white for print.
 */
export const CARD_SIZES = Object.freeze({
  a6:     { w: 105, h: 148, label: 'A6 · 105 × 148 mm' },
  a7:     { w: 74,  h: 105, label: 'A7 · 74 × 105 mm' },
  a4fold: { w: 105, h: 148, label: 'A4 · front + back, cut & fold' },
});

const T = {
  vi: {
    cp: 'Trạm', km: 'km', pace: 'pace', arrive: 'đến', cut: 'cut', carry: 'mang', fuel: 'Dinh dưỡng theo chặng',
    leg: 'chặng', time: 'thời gian', water: 'nước', gels: 'gel', na: 'Na', climbs: 'Dốc chính', start: 'XP', finish: 'Đích',
    notes: 'Ghi chú', sos: 'SOS / BTC', bib: 'BIB', remind: 'Nhắc nhở', hike: 'đi bộ', at: 'lúc',
    r1: (cp, t) => `Chậm ở đầu: đến ${cp} lúc ${t}, không sớm hơn quá 5′.`,
    r2: (km, t) => `Dốc gắt nhất km ${km}: đi bộ dốc, dùng gậy, ~${t}.`,
    r3: (a, b, ml) => `Chặng dài nhất ${a}→${b}: mang ≥ ${ml} ml.`,
    r4: (g) => `Ăn ${g} g carb/giờ: đều đặn mỗi 20–30′, đừng đợi đói.`,
    r5: (a, b, f, t) => `Bật đèn đầu km ${a}–${b} (${f}–${t}).`,
    r6: (c) => `Lên dốc: giữ HR ≤ ${c} bpm, vượt thì đi chậm lại.`,
    gelNote: (g) => `gel = ${g} g carb`,
    hint: 'Cắt theo viền ngoài · gấp đôi theo đường nét đứt ở giữa · bỏ vào túi zip chống nước',
    total: 'Tổng',
  },
  en: {
    cp: 'Aid', km: 'km', pace: 'pace', arrive: 'arrive', cut: 'cut', carry: 'carry', fuel: 'Fuel per leg',
    leg: 'leg', time: 'time', water: 'water', gels: 'gels', na: 'Na', climbs: 'Key climbs', start: 'Start', finish: 'Finish',
    notes: 'Notes', sos: 'SOS / race HQ', bib: 'BIB', remind: 'Reminders', hike: 'hike', at: 'at',
    r1: (cp, t) => `Start easy: reach ${cp} at ${t}, not > 5′ early.`,
    r2: (km, t) => `Hardest climb km ${km}: power-hike, poles, ~${t}.`,
    r3: (a, b, ml) => `Longest leg ${a}→${b}: carry ≥ ${ml} ml.`,
    r4: (g) => `Eat ${g} g carbs/h: every 20–30′, don't wait for hunger.`,
    r5: (a, b, f, t) => `Headlamp on km ${a}–${b} (${f}–${t}).`,
    r6: (c) => `Climbs: keep HR ≤ ${c} bpm; above it, slow down.`,
    gelNote: (g) => `gel = ${g} g carbs`,
    hint: 'Cut along the outer line · fold on the dashed middle line · keep it in a zip bag',
    total: 'Total',
  },
};

const esc = (s) => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));
/** "CP C2" → "C2", "CP15" → "15" — the card is tiny. */
export const shortName = (n) => String(n).replace(/^\s*(CP|Checkpoint|Aid|Trạm)\s*/i, '') || n;

/**
 * Course profile as SVG (viewBox in mm-ish units), with climbs shaded and aid
 * stations marked with their planned arrival clock.
 */
export function profileSVG(analysis, rec, plan, { width = 100, height = 34 } = {}) {
  const prof = analysis.profile, e = prof.eleSmooth, n = e.length, L = prof.dist[n - 1];
  const pad = { l: 6.5, r: 1.5, t: 8, b: 4 };
  const W = width - pad.l - pad.r, H = height - pad.t - pad.b;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { if (e[i] < lo) lo = e[i]; if (e[i] > hi) hi = e[i]; }
  const range = Math.max(20, hi - lo);
  const x = (m) => pad.l + m / L * W;
  const y = (v) => pad.t + H - (v - lo) / range * H;
  const step = Math.max(1, Math.floor(n / 400));
  const line = [];
  for (let i = 0; i < n; i += step) line.push(`${x(prof.dist[i]).toFixed(2)},${y(e[i]).toFixed(2)}`);
  line.push(`${x(prof.dist[n - 1]).toFixed(2)},${y(e[n - 1]).toFixed(2)}`);
  const base = (pad.t + H).toFixed(2);
  const area = `M${x(0).toFixed(2)},${base} L${line.join(' L')} L${x(L).toFixed(2)},${base} Z`;

  // climbs: darker fill under the profile
  const climbs = plan.climbs.map((c) => {
    const i0 = Math.round(c.startKm * 1000 / prof.step), i1 = Math.min(n - 1, Math.round(c.endKm * 1000 / prof.step));
    const pts = [];
    for (let i = i0; i <= i1; i += Math.max(1, Math.floor((i1 - i0) / 40))) pts.push(`${x(prof.dist[i]).toFixed(2)},${y(e[i]).toFixed(2)}`);
    pts.push(`${x(prof.dist[i1]).toFixed(2)},${y(e[i1]).toFixed(2)}`);
    return `<path d="M${x(prof.dist[i0]).toFixed(2)},${base} L${pts.join(' L')} L${x(prof.dist[i1]).toFixed(2)},${base} Z" fill="#555"/>`;
  }).join('');

  // elevation labels + km ticks
  const eTicks = [lo, hi].map(v => `<text x="${pad.l - 0.8}" y="${(y(v) + 1).toFixed(2)}" text-anchor="end" class="ax">${Math.round(v)}</text>`).join('');
  const kmStep = L > 60000 ? 20 : L > 25000 ? 10 : 5;
  let kTicks = '';
  for (let k = 0; k * 1000 <= L; k += kmStep) {
    kTicks += `<text x="${x(k * 1000).toFixed(2)}" y="${(height - 0.8).toFixed(2)}" text-anchor="middle" class="ax">${k}</text>`;
  }

  // aid stations: dashed line + two-row labels (name / clock), alternating heights
  const marks = rec.stations.map((s, k) => {
    const xs = x(s.km * 1000).toFixed(2), last = k === rec.stations.length - 1;
    const ty = k % 2 ? 2.7 : 6, anchor = last ? 'end' : 'middle';
    const tx = last ? (+xs).toFixed(2) : xs;
    return `<line x1="${xs}" y1="${ty + 0.6}" x2="${xs}" y2="${base}" class="cp"/>` +
      `<text x="${tx}" y="${ty}" text-anchor="${anchor}" class="lb"><tspan class="b">${esc(shortName(s.name))}</tspan> ${esc(s.arriveClock)}</text>`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" class="profile">
  <style>.ax{font:2.3px 'Barlow Condensed','Arial Narrow',sans-serif;fill:#333}.lb{font:2.7px 'Barlow Condensed','Arial Narrow',sans-serif;fill:#000}.b{font-weight:700}.cp{stroke:#000;stroke-width:.18;stroke-dasharray:.6 .5}</style>
  <path d="${area}" fill="#cfcfcf"/>${climbs}
  <polyline points="${line.join(' ')}" fill="none" stroke="#000" stroke-width=".3"/>
  ${eTicks}${kTicks}${marks}
</svg>`;
}

function stationRows(rec, gelCarbs) {
  return rec.stations.map((s) => {
    const gels = Math.max(0, Math.ceil(s.carryCarbsG / gelCarbs));
    return `<tr><td class="b">${esc(shortName(s.name))}</td><td>${s.km.toFixed(1)}</td><td>+${s.up}<br>−${s.down}</td>` +
      `<td>${esc(s.pace)}</td><td class="b big">${esc(s.arriveClock)}</td><td class="cut">${esc(s.cutoff || '')}</td>` +
      `<td>${s.carryFluidMl}<br>${gels} gel</td></tr>`;
  }).join('');
}

function front(rec, analysis, plan, L, gelCarbs, size) {
  const S = rec.summary, st = rec.settings;
  const svgW = 100, svgH = size === 'a7' ? 42 : 46;
  return `<section class="card front">
  <header><div class="t">${esc(rec.course.name || '')}</div>
    <div class="sub"><b>SUB ${esc(st.target)}</b> · ${esc(L.start)} ${esc(st.startTime)} → ${esc(S.finishClock)}${st.timeLimit ? ` · limit ${esc(st.timeLimit)}` : ''}</div>
    <div class="sub">${rec.course.km} km · +${rec.course.ascent} m · flat ${esc(S.flatPace)}/km · ${esc(L.bib)} ______</div></header>
  ${profileSVG(analysis, rec, plan, { width: svgW, height: svgH })}
  <table class="st"><thead><tr><th>${L.cp}</th><th>${L.km}</th><th>D±</th><th>${L.pace}</th><th>${L.arrive}</th><th>${L.cut}</th><th>${L.carry}<br>ml · gel</th></tr></thead>
  <tbody>${stationRows(rec, gelCarbs)}</tbody></table>
  <div class="foot">${esc(L.gelNote(gelCarbs))} · ${esc(L.total)} ${S.fuel.carbsG} g · ${(S.fuel.fluidMl / 1000).toFixed(1)} l</div>
</section>`;
}

function back(rec, plan, L, gelCarbs, size) {
  const compact = size === 'a7';   // smallest card: 3 climbs, 3 reminders, no notes lines
  const st = rec.settings, sodiumPerHour = st.sodiumPerHour;
  const fuelRows = rec.stations.map((s) => {
    const h = s.movingSec / 3600;
    return `<tr><td class="b">${esc(shortName(s.from))}→${esc(shortName(s.name))}</td><td>${esc(s.moving)}</td><td>${s.carryFluidMl}</td>` +
      `<td>${Math.max(0, Math.ceil(s.carryCarbsG / gelCarbs))}</td><td>${Math.round(h * sodiumPerHour / 50) * 50}</td></tr>`;
  }).join('');
  const top = rec.climbs.slice().sort((a, b) => b.gain * b.gain / b.lengthKm - a.gain * a.gain / a.lengthKm).slice(0, compact ? 3 : 4)
    .sort((a, b) => a.startKm - b.startKm);
  const climbRows = top.map(c => `<tr><td>${c.startKm.toFixed(1)}–${c.endKm.toFixed(1)}</td><td>+${c.gain}</td><td>${c.avgGrade}%</td>` +
    `<td>${esc(c.time)}</td><td class="b">${esc(c.startClock)}</td></tr>`).join('');

  const first = rec.stations[0];
  const hardest = rec.climbs.slice().sort((a, b) => b.gain * b.gain / b.lengthKm - a.gain * a.gain / a.lengthKm)[0];
  const longest = rec.stations.slice(0, -1).length ? rec.stations.slice().sort((a, b) => b.movingSec - a.movingSec)[0] : null;
  const dk = rec.daylight && rec.daylight.dark.length ? rec.daylight.dark : [];
  const reminders = [
    ...dk.map(d => L.r5(d.fromKm.toFixed(1), d.toKm.toFixed(1), d.from, d.to)),
    rec.physiology && rec.physiology.hrCap && rec.physiology.hrCapOk ? L.r6(rec.physiology.hrCap) : null,
    rec.stations.length > 1 ? L.r1(shortName(first.name), first.arriveClock) : null,
    hardest ? L.r2(`${hardest.startKm.toFixed(0)}–${hardest.endKm.toFixed(0)}`, hardest.time) : null,
    longest && rec.stations.length > 1 ? L.r3(shortName(longest.from), shortName(longest.name), longest.carryFluidMl) : null,
    L.r4(st.carbsPerHour),
  ].filter(Boolean).slice(0, compact ? 3 : 4).map(t => `<li>${esc(t)}</li>`).join('');

  return `<section class="card back">
  <h3>${esc(L.fuel)}</h3>
  <table class="fu"><thead><tr><th>${L.leg}</th><th>${L.time}</th><th>${L.water} ml</th><th>${L.gels}</th><th>${L.na} mg</th></tr></thead><tbody>${fuelRows}</tbody></table>
  <h3>${esc(L.climbs)}</h3>
  <table class="cl"><thead><tr><th>${L.km}</th><th>D+</th><th>%</th><th>${L.time}</th><th>${L.at}</th></tr></thead><tbody>${climbRows}</tbody></table>
  <h3>${esc(L.remind)}</h3><ol class="rm">${reminders}</ol>
  ${compact ? '' : `<h3>${esc(L.notes)}</h3><div class="lines"><i></i><i></i></div>`}
  <div class="sos">${esc(L.sos)}: ____________________</div>
</section>`;
}

/**
 * Printable pocket card (HTML). Sizes: a6 (default) | a7 | a4fold.
 * @param {import('./analyze.js').Analysis} analysis
 * @param {object} plan  planRace() result
 * @param {object} rec   planRecord()
 * @param {{size?: 'a6'|'a7'|'a4fold', gelCarbs?: number, autoPrint?: boolean, fontBase?: string}} [opts]  fontBase: URL of the fonts/ folder
 */
export function toRaceCardHTML(analysis, plan, rec, { size = 'a6', gelCarbs = 25, autoPrint = false, fontBase = null } = {}) {
  const L = T[rec.settings.lang] || T.vi;
  const sz = CARD_SIZES[size] || CARD_SIZES.a6;
  const scale = size === 'a7' ? 0.74 : 1;                  // A7 is A6 scaled by 1/√2 ≈ 0.707; text kept a bit larger
  const f = (pt) => (pt * scale).toFixed(2) + 'pt';
  const fold = size === 'a4fold';
  const faces = fontBase ? [400, 700].flatMap(wt => ['latin', 'latin-ext', 'vietnamese'].map(sub =>
    `@font-face { font-family: "Barlow Condensed"; font-weight: ${wt}; src: url("${fontBase}barlow-condensed-${sub}-${wt}-normal.woff2") format("woff2"); }`)).join('\n  ') : '';
  const page = fold ? '@page { size: A4 portrait; margin: 0; }' : `@page { size: ${sz.w}mm ${sz.h}mm; margin: 0; }`;
  const sheet = fold
    ? `<div class="sheet"><div class="pair">${front(rec, analysis, plan, L, gelCarbs, size)}${back(rec, plan, L, gelCarbs, size)}</div>
       <div class="hint">✂ ${esc(L.hint)} · ${esc(sz.label)}</div></div>`
    : `${front(rec, analysis, plan, L, gelCarbs, size)}${back(rec, plan, L, gelCarbs, size)}`;

  return `<!DOCTYPE html><html lang="${esc(rec.settings.lang)}"><head><meta charset="utf-8">
<title>Race card · ${esc(rec.course.name)} · SUB ${esc(rec.settings.target)}</title>
<style>
  ${faces}
  ${page}
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Barlow Condensed", "Arial Narrow", "Roboto Condensed", sans-serif; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .card { width: ${sz.w}mm; height: ${sz.h}mm; padding: ${fold ? 4 : 3.5}mm; overflow: hidden; page-break-after: always; break-after: page; display: flex; flex-direction: column; gap: 1.2mm; }
  header .t { font-size: ${f(13)}; font-weight: 700; line-height: 1.05; }
  header .sub { font-size: ${f(8.8)}; line-height: 1.25; }
  svg.profile { width: 100%; height: auto; display: block; }
  table { width: 100%; border-collapse: collapse; font-size: ${f(9.2)}; line-height: 1.12; }
  .back table { font-size: ${f(9.6)}; } .back td { padding: .8mm .6mm; }
  table.st td { padding: .75mm .6mm; }
  th { font-size: ${f(7)}; text-transform: uppercase; text-align: left; border-bottom: .3mm solid #000; padding: .4mm .6mm; }
  td { border-bottom: .15mm solid #999; padding: .5mm .6mm; vertical-align: middle; }
  td.b, .b { font-weight: 700; } td.big { font-size: ${f(12)}; } td.cut { min-width: 8mm; }
  .foot { font-size: ${f(7.6)}; color: #333; margin-top: auto; }
  h3 { font-size: ${f(9.6)}; margin: 1.4mm 0 .4mm; text-transform: uppercase; letter-spacing: .03em; border-bottom: .3mm solid #000; }
  ol.rm { margin: 0; padding-left: 4mm; font-size: ${f(9)}; line-height: 1.22; } ol.rm li { margin-bottom: .4mm; }
  .lines i { display: block; border-bottom: .15mm solid #999; height: ${f(13)}; }
  .sos { font-size: ${f(9)}; font-weight: 700; margin-top: auto; }
  ${fold ? `.sheet { width: 210mm; padding-top: 10mm; } .pair { display: flex; width: 210mm; border: .3mm solid #000; }
  .pair .card { page-break-after: auto; break-after: auto; } .pair .front { border-right: .3mm dashed #000; }
  .hint { font: 8pt sans-serif; color: #555; text-align: center; margin-top: 2mm; }` : ''}
  @media screen { body { background: #888; padding: 8mm; } .card, .pair { background: #fff; margin: 0 auto 6mm; box-shadow: 0 1mm 4mm rgba(0,0,0,.4); } .sheet { margin: 0 auto; background: none; } }
</style></head><body>
${sheet}
${autoPrint ? '<script>window.onload = () => setTimeout(() => window.print(), 300);</script>' : ''}
</body></html>`;
}
