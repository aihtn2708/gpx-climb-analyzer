/** Sortable segment table + CSV export. */
import { gradeColor } from '../core/grades.js';
import { fmt } from './format.js';

const SORTERS = {
  fiets: s => s.fiets,
  avg: s => Math.abs(s.avgGrade),
  max1k: s => (s.max1k ? Math.abs(s.max1k.grade) : -1),
  max100: s => (s.max100 ? Math.abs(s.max100.grade) : -1),
  gain: s => s.gainAbs,
  start: s => -s.startKm,
};

export const sortSegments = (segs, key) => {
  const val = SORTERS[key] || SORTERS.fiets;
  return segs.slice().sort((a, b) => val(b) - val(a));
};

const HEAD = ['#', 'Loại', 'Km', 'Dài (km)', 'Độ cao (m)', 'Chênh (m)', 'Dốc TB', 'Max 100 m', 'Max 1 km', 'FIETS', 'Hạng'];

function row(s, idx, selected) {
  const isClimb = s.type === 'climb';
  return `<tr data-i="${idx}" class="${selected ? 'sel' : ''}">
    <td>${s.rank}</td>
    <td><span class="tag ${s.type}">${isClimb ? 'LEO' : 'ĐỔ'}</span></td>
    <td>${fmt(s.startKm, 2)} → ${fmt(s.endKm, 2)}</td>
    <td>${fmt(s.lengthKm, 2)}</td>
    <td>${fmt(s.startEle)} → ${fmt(s.endEle)}</td>
    <td>${isClimb ? '+' : '−'}${fmt(s.gainAbs)}</td>
    <td><span class="gbar" style="background:${gradeColor(s.avgGrade)}"></span>${fmt(Math.abs(s.avgGrade), 1)}%</td>
    <td>${s.max100 ? fmt(Math.abs(s.max100.grade), 0) + '%' : '–'}</td>
    <td>${s.max1k ? fmt(Math.abs(s.max1k.grade), 1) + '%' : '–'}</td>
    <td>${fmt(s.fiets, 2)}</td>
    <td>${isClimb ? s.category : ''}</td>
  </tr>`;
}

export class SegmentTable {
  /**
   * @param {HTMLTableElement} table
   * @param {(seg) => void} onPick
   */
  constructor(table, onPick) {
    this.table = table;
    this.segs = [];
    this.sortKey = 'fiets';
    table.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-i]');
      if (tr) onPick(this.segs[+tr.dataset.i]);
    });
  }

  setSort(key) { this.sortKey = key; this.render(this.segs, this.selected); }

  render(segs, selected) {
    this.segs = segs;
    this.selected = selected;
    const body = sortSegments(segs, this.sortKey).map(s => row(s, segs.indexOf(s), s === selected)).join('')
      || `<tr><td colspan="${HEAD.length}" style="text-align:center;color:var(--muted)">Không có đoạn nào</td></tr>`;
    this.table.innerHTML = `<thead><tr>${HEAD.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody>`;
  }

  highlight(selected) {
    this.selected = selected;
    const i = this.segs.indexOf(selected);
    this.table.querySelectorAll('tbody tr[data-i]').forEach(tr => tr.classList.toggle('sel', +tr.dataset.i === i));
  }

  /** CSV (UTF-8 with BOM so Excel shows Vietnamese correctly), in the current sort order. */
  toCsv() {
    const head = ['type', 'rank', 'start_km', 'end_km', 'length_km', 'start_ele_m', 'end_ele_m', 'elevation_change_m',
      'avg_grade_pct', 'max100m_pct', 'max1km_pct', 'max1km_start_km', 'fiets', 'category'];
    const rows = sortSegments(this.segs, this.sortKey).map(s => [
      s.type, s.rank, fmt(s.startKm, 3), fmt(s.endKm, 3), fmt(s.lengthKm, 3), fmt(s.startEle, 1), fmt(s.endEle, 1),
      fmt(s.net, 1), fmt(s.avgGrade, 2), s.max100 ? fmt(s.max100.grade, 2) : '', s.max1k ? fmt(s.max1k.grade, 2) : '',
      s.max1k ? fmt(s.max1k.startKm, 3) : '', fmt(s.fiets, 3), s.type === 'climb' ? s.category : '']);
    return '﻿' + [head, ...rows].map(r => r.join(',')).join('\n');
  }
}
