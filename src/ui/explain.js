/**
 * "How was this simulated?" tooltips: every summary figure and every chart section, explained with the
 * plan's own numbers. Pure string building from a plan; no DOM except the hover helper at the bottom.
 */
import { fmtDuration, fmtPace, minettiCost, STOP_PROFILES, STOP_LATE, MODES, TECHNICALITY } from '../core/strategy.js';
import { esc } from './dom.js';

const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const pct = (v) => `${Math.round(v * 100)}%`;
const mss = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
const row = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
const box = (title, rows, note) =>
  `<b>${esc(title)}</b><table>${rows.join('')}</table>${note ? `<div class="ex-note">${note}</div>` : ''}`;

const TX = {
  vi: {
    finish: 'Thời gian về đích', clock: 'Giờ về đích', flat: 'Pace quy đổi đường bằng', avg: 'Pace di chuyển TB',
    eff: 'Pace km-effort', stops: 'Di chuyển + dừng', sun: 'Mặt trời', limit: 'So với giới hạn', fit: 'Ước tính theo thể lực',
    hr: 'Nhịp tim trung bình', kcal: 'Năng lượng', section: 'Mô phỏng đoạn này',
    target: 'mục tiêu', moving: 'di chuyển', stopsT: 'dừng ở trạm', start: 'xuất phát', locked: 'chặng đã khóa', capped: 'đoạn bị giới hạn HR',
    weights: 'Σ trọng số (km quy đổi)', solve: 'Giải', simFin: 'Mỗi đoạn 100 m: thời gian = trọng số × pace đường bằng. Pace đường bằng được giải để tổng thời gian đúng mục tiêu.',
    flatNote: 'Trọng số = độ dài × hệ số dốc (Minetti) × hao hụt sức. Đoạn khóa/giới hạn HR có thời gian cố định nên bị trừ ra trước khi chia.',
    dist: 'cự ly', ascent: 'tổng leo', ke: 'km-effort = km + D+/100 (ITRA)',
    stopRule: (p, late) => `Mỗi trạm = phút cơ bản theo loại (${p}) × (1 + ${late} × tiến độ): càng về cuối càng dừng lâu hơn.`,
    profile: 'kiểu dừng', sunNote: 'Công thức NOAA; bình minh/hoàng hôn dân sự khi mặt trời ở 6° dưới chân trời.',
    vo2: 'VO2max', need: 'cường độ cần (TB %VO2R)', hold: 'người chạy thời gian này giữ được', fitNote: 'Tìm thời gian T sao cho cường độ cần = mức giữ được trong T giờ (cùng mô hình cung đường, bỏ khóa và giới hạn HR).',
    hrNote: 'HR = HR nghỉ + (%VO2R + trôi tim) × (HR max − HR nghỉ). %VO2R = (VO2 − 3.5) / (VO2max − 3.5). Trôi tim tăng dần tới +5% HRR sau 2 giờ.',
    kcalNote: 'kcal = Σ chi phí năng lượng (J/kg/m) × (cơ thể + balo) × quãng đường + tiêu hao nghỉ, chia 4184.',
    grade: 'độ dốc', minetti: 'Minetti C(i)', factor: 'hệ số dốc', floor: 'sàn xuống dốc', climbK: 'kiểu VĐV', fat: 'hao hụt sức',
    weight: 'trọng số', time: 'thời gian', pace: 'pace', mode: 'cách đi', scale: 'tỉ lệ chặng khóa', capT: 'theo giới hạn HR',
    vo2s: 'VO2 cần', inten: '%VO2R', drift: 'trôi tim', hrS: 'HR ước tính', cost: 'chi phí năng lượng',
    modeRule: `chạy < ${MODES.mixed}% ≤ chạy/đi bộ < ${MODES.hike}% ≤ đi bộ dốc; xuống dốc ≤ ${MODES.steepDown}% = xuống gắt`,
  },
  en: {
    finish: 'Finish time', clock: 'Finish clock', flat: 'Flat-equivalent pace', avg: 'Avg moving pace',
    eff: 'Per km-effort', stops: 'Moving + stops', sun: 'Sun', limit: 'vs time limit', fit: 'Fitness-based estimate',
    hr: 'Average heart rate', kcal: 'Energy', section: 'How this section was simulated',
    target: 'target', moving: 'moving', stopsT: 'aid-station stops', start: 'start', locked: 'locked legs', capped: 'HR-capped sections',
    weights: 'Σ weights (flat-equivalent km)', solve: 'Solve', simFin: 'Each 100 m section: time = weight × flat pace. The flat pace is solved so the total equals the target.',
    flatNote: 'Weight = length × grade factor (Minetti) × fatigue. Locked and HR-capped sections have fixed times, so they come off before dividing.',
    dist: 'distance', ascent: 'ascent', ke: 'km-effort = km + D+/100 (ITRA)',
    stopRule: (p, late) => `Each station = base minutes by type (${p}) × (1 + ${late} × progress): later stops are longer.`,
    profile: 'stop style', sunNote: 'NOAA equations; civil dawn/dusk at the sun 6° below the horizon.',
    vo2: 'VO2max', need: 'needed (avg %VO2R)', hold: 'runners of this duration hold', fitNote: 'Finds T where needed intensity = what runners hold for T hours (same course model, no locks or HR cap).',
    hrNote: 'HR = HRrest + (%VO2R + drift) × (HRmax − HRrest). %VO2R = (VO2 − 3.5) / (VO2max − 3.5). Drift ramps to +5% HRR by 2 h.',
    kcalNote: 'kcal = Σ energy cost (J/kg/m) × (body + pack) × distance + resting use, ÷ 4184.',
    grade: 'grade', minetti: 'Minetti C(i)', factor: 'grade factor', floor: 'descent floor', climbK: 'runner type', fat: 'fatigue',
    weight: 'weight', time: 'time', pace: 'pace', mode: 'mode', scale: 'locked-leg scale', capT: 'set by HR cap',
    vo2s: 'VO2 needed', inten: '%VO2R', drift: 'drift', hrS: 'estimated HR', cost: 'energy cost',
    modeRule: `run < ${MODES.mixed}% ≤ run/hike < ${MODES.hike}% ≤ hike; descents ≤ ${MODES.steepDown}% = steep`,
  },
};

/** Explanations for the summary cards, keyed like the cards in strategy-panel. */
export function explainSummary(plan, analysis) {
  const o = plan.options, s = plan.summary, L = TX[o.lang] || TX.vi, ph = plan.physio;
  const km = analysis.totalKm;
  const out = {};
  out.finish = box(L.finish, [
    row(L.moving, fmtDuration(s.movingSec)), row('+ ' + L.stopsT, fmtDuration(s.stopsSec)), row('= ', `<b>${fmtDuration(s.finishSec)}</b>`),
  ], L.simFin);
  out.clock = box(L.clock, [row(L.start, o.startTime), row('+ ' + L.finish.toLowerCase(), fmtDuration(s.finishSec)), row('= ', `<b>${s.finishClock}</b>`)]);
  const rem = (o.targetSec || s.finishSec) - s.stopsSec - s.lockedSec - s.cappedSec;
  const remW = s.totalWeight - s.lockedW - s.cappedW;
  out.flat = box(L.flat, [
    row(L.target, fmtDuration(o.targetSec || s.finishSec)), row('− ' + L.stopsT, fmtDuration(s.stopsSec)),
    s.lockedSec ? row('− ' + L.locked, fmtDuration(s.lockedSec)) : '', s.cappedSec ? row('− ' + L.capped, fmtDuration(s.cappedSec)) : '',
    row(L.weights, f1(remW)),
    row(L.solve, `${fmtDuration(rem)} ÷ ${f1(remW)} = <b>${fmtPace(s.flatPaceSec)}/km</b>`),
  ], L.flatNote);
  out.avg = box(L.avg, [row(L.moving, fmtDuration(s.movingSec)), row('÷ ' + L.dist, `${f2(km)} km`), row('= ', `<b>${fmtPace(s.avgPaceSec)}/km</b>`)]);
  out.eff = box(L.eff, [
    row(L.dist, `${f2(km)} km`), row(`+ ${L.ascent} / 100`, `${Math.round(analysis.ascent)} m → ${f1(analysis.ascent / 100)}`),
    row('= km-effort', f1(s.kmEffort)), row(`${L.moving} ÷ km-effort`, `<b>${fmtPace(s.effortPaceSec)}</b>`),
  ], L.ke);
  const prof = STOP_PROFILES[o.stopProfile] || STOP_PROFILES.typical;
  out.stops = box(L.stops, plan.legs.filter(l => l.stationType).map(l => row(esc(l.to), `${f1(l.stopSec / 60)} min (${l.stationType}, km ${f1(l.endKm)})`))
    .concat([row(L.stopsT, `<b>${fmtDuration(s.stopsSec)}</b> = ${pct(s.stopShare)}`)]),
    L.stopRule(`${L.profile} ${o.stopProfile}: water ${prof.water} · aid ${prof.aid} · major ${prof.major}`, STOP_LATE));
  if (plan.daylight) {
    const c = plan.daylight.clocks;
    out.sun = box(`${L.sun} · ${o.date} · UTC${plan.daylight.utcOffset >= 0 ? '+' : ''}${plan.daylight.utcOffset}`,
      [row('dawn', c.dawn), row('sunrise', c.sunrise), row('sunset', c.sunset), row('dusk', c.dusk),
        ...plan.daylight.dark.map(d => row('🔦', `km ${f1(d.fromKm)}–${f1(d.toKm)} (${d.fromClock}–${d.toClock})`))], L.sunNote);
  }
  if (s.limitMarginSec != null) out.limit = box(L.limit, [row('limit', fmtDuration(o.timeLimitSec)), row('− ' + L.finish.toLowerCase(), fmtDuration(s.finishSec)), row('= ', `<b>${s.limitMarginSec < 0 ? '−' : '+'}${fmtDuration(Math.abs(s.limitMarginSec))}</b>`)]);
  if (ph && ph.predictedSec) {
    const r = ph.runner;
    out.fit = box(L.fit, [
      row(L.vo2, `${f1(r.vo2max)} (${r.vo2Source}${r.recent ? `: ${f1(r.recent.km)} km ${fmtDuration(r.recent.sec)}` : ''})`),
      row(`${L.need} @ ${fmtDuration(s.finishSec)}`, pct(ph.meanIntensity)), row(L.hold, pct(ph.sustainable)),
      row('→', `<b>${fmtDuration(ph.predictedSec)}</b>`),
    ], L.fitNote);
  }
  if (ph && ph.hrAvg) {
    const r = ph.runner;
    out.hr = box(L.hr, [
      row('HR rest · max', `${r.hrRest} · ${r.hrMax} (${r.hrMaxSource})`), row(L.need, pct(ph.meanIntensity)),
      row('avg', `<b>${ph.hrAvg} bpm</b>`), ph.capBpm ? row('cap', `${ph.capBpm}${ph.capOk === false ? ' ✗' : ''}`) : '',
      ...ph.zones.map(z => row(`Z${z.z} ${z.lo}–${z.hi}`, pct(z.share))),
    ], L.hrNote);
  }
  if (ph && ph.kcal) {
    const r = ph.runner;
    out.kcal = box(L.kcal, [
      row('body + pack', `${r.weightKg} + ${r.packKg} kg`), row('total', `<b>${Math.round(ph.kcal)} kcal</b>`),
      row('/ h', Math.round(ph.kcalPerHour)), row(`carbs ${o.carbsPerHour} g/h × 4`, `${o.carbsPerHour * 4} kcal/h = ${pct(ph.carbKcalShare)}`),
    ], L.kcalNote);
  }
  return out;
}

/** Step-by-step simulation of one 100 m section. */
export function explainBin(plan, bn, modeLabel = (m) => m) {
  const o = plan.options, L = TX[o.lang] || TX.vi, s = plan.summary;
  const len = bn.endM - bn.startM, i = Math.max(-0.45, Math.min(0.45, bn.grade / 100));
  const floor = TECHNICALITY[o.technicality] ?? TECHNICALITY.mixed;
  const rows = [
    row(`km ${f2(bn.startM / 1000)}–${f2(bn.endM / 1000)}`, `${Math.round(len)} m`),
    row(L.grade, `${f1(bn.grade)}%`),
    row(L.minetti, `${f2(minettiCost(i))} J/kg/m ÷ 3.6 = ${f2(minettiCost(i) / 3.6)}`),
    row(L.factor, `${f2(bn.base)}${bn.base === floor && bn.grade < 0 ? ` (${L.floor} ${o.technicality})` : ''}`),
  ];
  if (bn.factor !== bn.base) rows.push(row(L.climbK, `${f2(bn.base)} → ${f2(bn.factor)}`));
  rows.push(row(L.fat, `× ${f2(bn.fat)}`));
  rows.push(row(L.weight, `${f2(len / 1000)} × ${f2(bn.factor)} × ${f2(bn.fat)} = ${f2(bn.weight)}`));
  if (bn.capSec) rows.push(row(L.time, `<b>${mss(bn.sec)}</b> (${L.capT})`));
  else rows.push(row(L.time, `${f2(bn.weight)} × ${fmtPace(s.flatPaceSec)}${bn.scale && Math.abs(bn.scale - 1) > 1e-6 ? ` × ${f2(bn.scale)} (${L.scale})` : ''} = <b>${mss(bn.sec)}</b>`));
  rows.push(row(L.pace, `${fmtPace(bn.paceSec)}/km · ${f1(len / bn.sec * 3.6)} km/h`));
  rows.push(row(L.mode, esc(modeLabel(bn.mode))));
  if (bn.vo2 != null) {
    const r = plan.physio.runner;
    rows.push(row(L.cost, `${f2(bn.cost)} J/kg/m × load ${f2(r.load)}`));
    rows.push(row(L.vo2s, `3.5 + ${f2(bn.cost)} × ${Math.round(len / bn.sec * 60)} m/min × ${f2(r.load)} ÷ 20.1<br>= <b>${f1(bn.vo2)}</b> ml/kg/min`));
    rows.push(row(L.inten, `(${f1(bn.vo2)} − 3.5) ÷ (${f1(r.vo2max)} − 3.5) = ${pct(bn.intensity)}`));
    if (bn.hr) rows.push(row(L.hrS, `${r.hrRest} + (${pct(bn.intensity)} + ${pct(bn.drift)} ${L.drift}) × ${r.hrMax - r.hrRest}<br>= <b>${Math.round(bn.hr)} bpm</b>`));
  }
  return box(L.section, rows, L.modeRule);
}

/** Show `html` in a floating box next to `anchor` (or at a point). */
export function showExplain(tip, html, rect) {
  tip.innerHTML = html;
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight, vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  let left, top;
  if (rect.side) {            // beside a point (chart cursor): right of it if it fits, else left
    left = rect.x + 16 + w <= vw - 8 ? rect.x + 16 : rect.x - 16 - w;
    top = rect.y - h / 2;
  } else {                    // under (or above) an element
    left = rect.left + rect.width / 2 - w / 2; top = rect.bottom + 8;
    if (top + h > vh - 8) top = rect.top - h - 8;
  }
  left = Math.max(8, Math.min(vw - w - 8, left));
  top = Math.max(8, Math.min(vh - h - 8, top));
  tip.style.left = `${left}px`; tip.style.top = `${top}px`;
}
