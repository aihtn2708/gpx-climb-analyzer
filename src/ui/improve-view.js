/**
 * Recommended finish time (step 2) and the improvement plan, rendered from core/improve.js results.
 */
import { fmtDuration } from '../core/strategy.js';
import { VO2_GAIN_CAP, DURABILITY_GAIN } from '../core/improve.js';
import { esc } from './dom.js';

const pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
const min = (s) => `${Math.round(s / 60)}′`;
export const roundUp5 = (sec) => Math.ceil(sec / 300) * 300;

const T = {
  vi: {
    step2: 'Thời gian gợi ý theo thể lực',
    rec: (p) => `Với thể lực hiện tại, cung đường này phù hợp với thời gian khoảng <b class="big">${p.sec}</b> <span class="range">(dao động ${p.lo}–${p.hi})</span>.`,
    basis: (p) => `Dựa trên VO2max ${p.vo2} (${p.src}), cung đường ${p.km} km / +${p.up} m, kiểu dừng ${p.stop}.`,
    src: { given: 'bạn nhập', trail: 'từ thành tích trail, hiệu chỉnh bằng mô hình', race: 'từ thành tích đường nhựa (Daniels VDOT)', hr: 'ước từ HR max / HR nghỉ, độ chính xác thấp' },
    use: (t) => `Dùng ${t} làm mục tiêu`, using: 'Mục tiêu đang dùng thời gian gợi ý.',
    faster: (p) => `Mục tiêu ${p.t} nhanh hơn gợi ý ${p.g}: xem kế hoạch cải thiện bên dưới.`,
    slower: (p) => `Mục tiêu ${p.t} chậm hơn gợi ý ${p.g}: mục tiêu an toàn, còn dư sức.`,
    close: (p) => `Mục tiêu ${p.t} sát với thể lực hiện tại.`,
    none: 'Nhập thành tích tham khảo (hoặc VO2max) ở bước 1 để App gợi ý thời gian phù hợp với thể lực. Hiện mục tiêu mặc định được ước theo pace đường bằng 8:00/km.',
    hrOnly: 'VO2max hiện chỉ được ước từ nhịp tim (độ chính xác thấp), nên App không dùng để gợi ý thời gian. Hãy nhập thành tích tham khảo hoặc VO2max ở bước 1.',
    badRef: 'Thành tích tham khảo chưa hợp lệ (xem dòng kiểm tra ở bước 1), nên chưa có thời gian gợi ý.',
    title: 'Kế hoạch cải thiện', computing: 'Đang tính kế hoạch cải thiện…',
    intro: (p) => `Mục tiêu ${p.t} nhanh hơn thời gian gợi ý ${p.pred} khoảng ${p.gap} (${p.gapPct}). Bảng dưới cho biết mỗi yếu tố rút ngắn được bao nhiêu, tính bằng cùng mô hình, áp dụng lần lượt:`,
    lever: 'Yếu tố', saved: 'Rút ngắn', after: 'Thời gian sau đó', kind: 'Loại',
    exec: 'ngày đua', train: 'tập luyện',
    levers: {
      stops: (d) => `Dừng CP theo kiểu thi đấu thành tích (thay vì "${({ typical: 'phổ biến', relaxed: 'thong thả' })[d.from] || d.from}")`,
      pack: (d) => `Balo nhẹ hơn: ${d.from} → ${d.to} kg`,
      durability: () => `Sức bền dài (long run, back-to-back): duy trì thêm ${DURABILITY_GAIN * 100}% dự trữ nhịp tim trong suốt cuộc đua`,
      descents: () => 'Kỹ thuật đổ dốc: nhanh hơn khoảng 6% trên các đoạn đổ dốc',
    },
    aerobic: (p) => `Thể lực hiếu khí: VO2max ${p.v0} → ${p.v1} (+${p.g})`,
    aerobicNone: 'Thể lực hiếu khí: không cần tăng VO2max',
    aerobicMax: 'Thể lực hiếu khí: cần tăng VO2max hơn 60%, ngoài phạm vi mô hình',
    ok: (p) => `<b>Khả thi.</b> Với ${p.w} tuần chuẩn bị, mục tiêu ${p.t} có thể đạt được nếu thực hiện các yếu tố trên${p.gain ? `; mức tăng VO2max cần thiết (+${p.gain}) nằm trong khoảng có thể đạt (+${p.reach})` : ''}.`,
    no: (p) => `<b>Chưa khả thi trong ${p.w} tuần.</b> Mức tăng VO2max cần thiết là ${p.gain}, trong khi ${p.w} tuần chỉ cho phép khoảng +${p.reach}${p.need ? ` (cần khoảng ${p.need} tuần)` : ''}. Mục tiêu thực tế: <b>${p.real}</b>.`,
    useReal: (t) => `Dùng ${t} làm mục tiêu`,
    weeksNote: (fromDate) => (fromDate ? 'Số tuần tính từ hôm nay tới ngày đua.' : 'Chưa có ngày đua: giả định 12 tuần chuẩn bị. Nhập ngày đua ở bước 3 để tính chính xác.'),
    phases: 'Kế hoạch tập luyện theo giai đoạn', phase: 'Giai đoạn', weeks: 'Số tuần', dplus: 'Leo / tuần', long: 'Chạy dài', focus: 'Buổi trọng tâm',
    names: { base: 'Nền tảng', build: 'Phát triển', peak: 'Chuyên biệt', taper: 'Giảm tải' },
    s: {
      easyZ2: () => 'Chạy nền Z1–Z2, 3–4 buổi/tuần',
      hillRepeats: (x) => `Lặp dốc ${x.grade}%: 6–10 × ${x.lengthM} m ở Z3–Z4, xuống nhẹ nhàng`,
      hillRepeatsLong: (x) => `Leo dốc dài ${x.grade}%: 3–5 × 10–15 phút ở Z3, mô phỏng dốc gắt nhất${x.fromKm != null ? ` (km ${x.fromKm}–${x.toKm})` : ''}`,
      strength: () => 'Sức mạnh 2 buổi/tuần: squat, lunge, step-up, bắp chân',
      gut: (x) => `Tập ăn trong buổi chạy dài: ${x.from} → ${x.to} g carb/giờ`,
      vo2Intervals: () => '5–6 × 3–4 phút ở Z4–Z5 lên dốc, nghỉ bằng thời gian chạy; 1 buổi/tuần',
      threshold: () => '2 × 20 phút hoặc 3 × 12 phút ở Z3–Z4; 1 buổi/tuần',
      descents: () => 'Tập đổ dốc trên địa hình kỹ thuật: bước ngắn, tần số bước cao; 1 buổi/tuần',
      packTrain: () => 'Chạy dài với balo và trang bị thi đấu; sắp xếp để balo nhẹ hơn 1 kg',
      backToBack: (x, ph) => `Hai buổi dài liền nhau cuối tuần: ${ph.longRunH} giờ + ${Math.round(ph.longRunH)/2} giờ`,
      raceSim: () => 'Một buổi mô phỏng ngày đua: pace, dinh dưỡng, trang bị',
      stopDrill: () => 'Tập dừng CP nhanh: chuẩn bị sẵn đồ ăn, nước; 1–2 phút mỗi trạm',
      taper: () => 'Giảm khối lượng 41–60%, giữ cường độ và tần suất (Bosquet 2007)',
      sharpen: () => 'Vài đoạn ngắn ở tốc độ thi đấu; ngủ đủ, nạp đủ carb 1–2 ngày trước giải',
    },
    note: `Các mức cải thiện là giả định của mô hình: tăng VO2max mỗi 4 tuần tập có cấu trúc khoảng 3% (VO2max dưới 40), 2% (40–50), 1% (50–60), 0.3% (từ 60), tối đa ${VO2_GAIN_CAP * 100}%; khối lượng leo và chạy dài là quy tắc kinh nghiệm theo cung đường. Kế hoạch mang tính định hướng; hãy điều chỉnh cùng HLV và theo khả năng hồi phục.`,
  },
  en: {
    step2: 'Recommended finish time',
    rec: (p) => `With your current fitness, this course suits a finish of about <b class="big">${p.sec}</b> <span class="range">(range ${p.lo}–${p.hi})</span>.`,
    basis: (p) => `Based on VO2max ${p.vo2} (${p.src}), the course ${p.km} km / +${p.up} m, stop style ${p.stop}.`,
    src: { given: 'your input', trail: 'from your trail race, calibrated with the model', race: 'from your road race (Daniels VDOT)', hr: 'estimated from max / resting HR, rough' },
    use: (t) => `Use ${t} as target`, using: 'The target uses the recommended time.',
    faster: (p) => `Your ${p.t} target is ${p.g} faster than recommended: see the improvement plan below.`,
    slower: (p) => `Your ${p.t} target is ${p.g} slower than recommended: a safe target with margin.`,
    close: (p) => `Your ${p.t} target matches your current fitness.`,
    none: 'Enter a reference race (or a VO2max) in step 1 for a finish time that fits your fitness. For now the default target is estimated from an 8:00/km flat pace.',
    hrOnly: 'VO2max is only estimated from heart rate (low accuracy), so it is not used for a recommendation. Enter a reference race or a VO2max in step 1.',
    badRef: 'The reference race is not valid yet (see the check line in step 1), so there is no recommendation.',
    title: 'Improvement plan', computing: 'Computing the improvement plan…',
    intro: (p) => `Your ${p.t} target is ${p.gap} (${p.gapPct}) faster than the recommended ${p.pred}. The table shows what each factor is worth, computed with the same model and applied in turn:`,
    lever: 'Factor', saved: 'Saves', after: 'Time after', kind: 'Type',
    exec: 'race day', train: 'training',
    levers: {
      stops: (d) => `Racer-style aid-station stops (instead of "${d.from}")`,
      pack: (d) => `Lighter pack: ${d.from} → ${d.to} kg`,
      durability: () => `Durability (long runs, back-to-back): hold ${DURABILITY_GAIN * 100}% more of HR reserve over the race`,
      descents: () => 'Descending skill: about 6% faster on descents',
    },
    aerobic: (p) => `Aerobic fitness: VO2max ${p.v0} → ${p.v1} (+${p.g})`,
    aerobicNone: 'Aerobic fitness: no VO2max gain needed',
    aerobicMax: 'Aerobic fitness: needs more than +60% VO2max, outside the model',
    ok: (p) => `<b>Feasible.</b> With ${p.w} weeks to prepare, ${p.t} is reachable with the factors above${p.gain ? `; the VO2max gain needed (+${p.gain}) is within what is reachable (+${p.reach})` : ''}.`,
    no: (p) => `<b>Not feasible in ${p.w} weeks.</b> It needs ${p.gain} more VO2max, while ${p.w} weeks allow about +${p.reach}${p.need ? ` (about ${p.need} weeks needed)` : ''}. Realistic target: <b>${p.real}</b>.`,
    useReal: (t) => `Use ${t} as target`,
    weeksNote: (fromDate) => (fromDate ? 'Weeks counted from today to race day.' : 'No race date yet: 12 weeks assumed. Set the race date in step 3 for an exact count.'),
    phases: 'Phased training plan', phase: 'Phase', weeks: 'Weeks', dplus: 'Climb / week', long: 'Long run', focus: 'Key sessions',
    names: { base: 'Base', build: 'Build', peak: 'Peak', taper: 'Taper' },
    s: {
      easyZ2: () => 'Easy running Z1–Z2, 3–4 runs a week',
      hillRepeats: (x) => `Hill repeats at ${x.grade}%: 6–10 × ${x.lengthM} m in Z3–Z4, easy down`,
      hillRepeatsLong: (x) => `Long climbs at ${x.grade}%: 3–5 × 10–15 min in Z3, like the hardest climb${x.fromKm != null ? ` (km ${x.fromKm}–${x.toKm})` : ''}`,
      strength: () => 'Strength twice a week: squats, lunges, step-ups, calves',
      gut: (x) => `Gut training on long runs: ${x.from} → ${x.to} g carbs/h`,
      vo2Intervals: () => '5–6 × 3–4 min uphill in Z4–Z5, equal recovery; once a week',
      threshold: () => '2 × 20 min or 3 × 12 min in Z3–Z4; once a week',
      descents: () => 'Descending practice on technical ground: short, quick steps; once a week',
      packTrain: () => 'Long runs with your race pack and kit; aim for a pack 1 kg lighter',
      backToBack: (x, ph) => `Back-to-back weekend: ${ph.longRunH} h + ${Math.round(ph.longRunH) / 2} h`,
      raceSim: () => 'One race simulation: pace, fuel and kit as on race day',
      stopDrill: () => 'Practise quick CP stops: food and fluid ready; 1–2 min per station',
      taper: () => 'Cut volume by 41–60%, keep intensity and frequency (Bosquet 2007)',
      sharpen: () => 'A few short race-pace efforts; sleep well, carb-load 1–2 days before',
    },
    note: `Improvement rates are model assumptions: VO2max gain per 4 weeks of structured training of about 3% (VO2max under 40), 2% (40–50), 1% (50–60), 0.3% (60+), at most ${VO2_GAIN_CAP * 100}% in total; weekly climbing and long-run lengths are rules of thumb scaled to the course. The plan is a guide: adjust it with a coach and to how you recover.`,
  },
};

/** Step 2: the recommended finish time, and how the target compares. */
export function renderRecommend(el, { lang, rec, runner, analysis, stopProfile, targetSec, targetAuto }) {
  const L = T[lang] || T.vi;
  if (!rec) {
    const why = runner && runner.recentError ? L.badRef : runner && runner.vo2Source === 'hr' ? L.hrOnly : L.none;
    el.innerHTML = `<h3 class="st-step"><span class="step">2</span>${L.step2}</h3><p class="hint">${why}</p>`; return;
  }
  const sec = fmtDuration(rec.sec), use = fmtDuration(roundUp5(rec.sec));
  const g = (targetSec - rec.sec) / rec.sec;
  const cmp = targetAuto ? L.using
    : g < -0.02 ? L.faster({ t: fmtDuration(targetSec), g: pct(-g) })
      : g > 0.02 ? L.slower({ t: fmtDuration(targetSec), g: pct(g) }) : L.close({ t: fmtDuration(targetSec) });
  const stopName = lang === 'en' ? stopProfile : ({ racer: 'thi đấu thành tích', typical: 'phổ biến', relaxed: 'thong thả' })[stopProfile] || stopProfile;
  el.innerHTML = `<h3 class="st-step"><span class="step">2</span>${L.step2}</h3>
    <div class="rec-box">
      <p>${L.rec({ sec, lo: fmtDuration(rec.lo), hi: fmtDuration(rec.hi) })}</p>
      <p class="hint">${L.basis({ vo2: runner.vo2max.toFixed(1), src: L.src[runner.vo2Source] || runner.vo2Source, km: analysis.totalKm.toFixed(1), up: Math.round(analysis.ascent), stop: esc(stopName) })}</p>
      <p class="rec-cmp ${g < -0.02 && !targetAuto ? 'behind' : 'ahead'}">${cmp}</p>
      ${targetAuto ? '' : `<button type="button" class="btn small" data-use-target="${roundUp5(rec.sec)}">${L.use(use)}</button>`}
    </div>`;
}

/** Improvement plan box. `plan` from improvementPlan(); null hides it. */
export function renderImprove(el, { lang, plan, computing }) {
  const L = T[lang] || T.vi;
  if (computing) { el.hidden = false; el.innerHTML = `<h3>${L.title}</h3><p class="hint">${L.computing}</p>`; return; }
  if (!plan || !plan.needed) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  const a = plan.aerobic;
  const rows = plan.levers.map(l => `<tr><td>${L.levers[l.key](l.detail)}</td><td>${l.key === 'stops' || l.key === 'pack' ? L.exec : L.train}</td><td class="ahead">−${min(l.savedSec)}</td><td>${fmtDuration(l.toSec)}</td></tr>`);
  const aer = a.vo2Needed == null ? L.aerobicMax : a.gainPct > 0
    ? L.aerobic({ v0: plan.vo2max.toFixed(1), v1: a.vo2Needed.toFixed(1), g: pct(a.gainPct, 1) }) : L.aerobicNone;
  const aerSaved = a.gainPct > 0 ? Math.max(0, plan.afterLeversSec - plan.targetSec) : 0;
  rows.push(`<tr><td>${aer}</td><td>${L.train}</td><td class="ahead">${aerSaved ? '−' + min(aerSaved) : '—'}</td><td>${a.gainPct > 0 && a.vo2Needed != null ? fmtDuration(plan.targetSec) : ''}</td></tr>`);
  const verdict = plan.feasible
    ? L.ok({ w: plan.weeks, t: fmtDuration(plan.targetSec), gain: a.gainPct > 0 ? pct(a.gainPct, 1) : '', reach: pct(a.reachablePct, 1) })
    : L.no({ w: plan.weeks, gain: a.gainPct == null ? '> 60%' : '+' + pct(a.gainPct, 1), reach: pct(a.reachablePct, 1), need: a.weeksNeeded, real: fmtDuration(plan.realisticSec) });
  const phases = plan.phases.map(ph => `<tr><td><b>${L.names[ph.key]}</b></td><td>${ph.weeks}</td><td>${ph.dplusWeek} m</td><td>${ph.longRunH} h</td>
    <td><ul>${ph.sessions.map(x => `<li>${L.s[x.k](x, ph)}</li>`).join('')}</ul></td></tr>`).join('');
  el.innerHTML = `<h3>${L.title}</h3>
    <p>${L.intro({ t: fmtDuration(plan.targetSec), pred: fmtDuration(plan.predictedSec), gap: fmtDuration(plan.gapSec), gapPct: pct(plan.gapPct, 1) })}</p>
    <div class="table-wrap"><table class="imp-table"><thead><tr><th>${L.lever}</th><th>${L.kind}</th><th>${L.saved}</th><th>${L.after}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
    <p class="imp-verdict ${plan.feasible ? 'ok' : 'no'}">${verdict}
      ${plan.feasible ? '' : `<button type="button" class="btn small" data-use-target="${roundUp5(plan.realisticSec)}">${L.useReal(fmtDuration(roundUp5(plan.realisticSec)))}</button>`}</p>
    <p class="hint">${L.weeksNote(plan.weeksFromDate)}</p>
    ${plan.phases.length ? `<h4>${L.phases}</h4><div class="table-wrap"><table class="imp-table phases"><thead><tr><th>${L.phase}</th><th>${L.weeks}</th><th>${L.dplus}</th><th>${L.long}</th><th>${L.focus}</th></tr></thead><tbody>${phases}</tbody></table></div>` : ''}
    <p class="hint">${L.note}</p>`;
}
