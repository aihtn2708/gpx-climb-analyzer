/** Summary cards and grade legend. */
import { GRADE_CLASSES } from '../core/grades.js';
import { $, esc } from './dom.js';
import { fmt } from './format.js';

export function renderSummary(analysis) {
  const r = analysis;
  const top = r.climbs.find(c => c.rank === 1);
  const cards = [
    ['title', esc(r.name || '—'), 'Tên cung đường'],
    ['', fmt(r.totalKm, 2) + '<small>km</small>', 'Cự ly'],
    ['', '+' + fmt(r.ascent) + '<small>m</small>', 'Tổng leo'],
    ['', '−' + fmt(r.descent) + '<small>m</small>', 'Tổng đổ'],
    ['', fmt(r.minEle) + '–' + fmt(r.maxEle) + '<small>m</small>', 'Độ cao thấp–cao'],
    ['', String(r.climbs.length), 'Số đoạn dốc'],
    ['', top ? `${fmt(top.startKm, 1)}–${fmt(top.endKm, 1)}<small>km</small>` : '–', 'Đoạn gắt nhất'],
  ];
  $('summary').innerHTML = cards
    .map(([cls, v, k]) => `<div class="card ${cls}"><div class="v">${v}</div><div class="k">${k}</div></div>`)
    .join('');
}

export function renderLegend() {
  $('legend').innerHTML = GRADE_CLASSES
    .map(c => `<span><i style="background:${c.color}"></i>${c.label}</span>`)
    .join('');
}
