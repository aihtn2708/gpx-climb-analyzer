/** Race-strategy panel: SUB target → plan, chart, advice, tables, CSV, printable pace band. */
import {
  planRace, parseDuration, fmtDuration, fmtPace, fmtClock, STRATEGY_DEFAULTS, STATION_TYPES,
  projectFromCheckpoint, elapsedFromClock, predictFinish,
} from '../core/strategy.js';
import { improvementPlan } from '../core/improve.js';
import { parseRaceTime, checkReference, RACE_PRESETS } from '../core/reference.js';
import { resolveRunner } from '../core/physiology.js';
import { renderRecommend, renderImprove, roundUp5 } from './improve-view.js';
import { guessUtcOffset } from '../core/daylight.js';
import { explainSummary, explainBin, showExplain } from './explain.js';
import { fetchLegWeather } from '../core/weather.js';
import { planRecord, exportPlan, EXPORT_FORMATS, planFileStem, toHTML } from '../core/plan-export.js';
import { toRaceCardHTML } from '../core/race-card.js';
import { $, esc, status, downloadBlob, fileStem, hiDpiContext } from './dom.js';

const MODE_COLORS = { run: '#2fbf3a', mixed: '#ffd21a', hike: '#ff2a2a', down: '#3a9bff', steepDown: '#8b5cf6' };
const MODE_LABELS = {
  vi: { run: 'Chạy', mixed: 'Chạy/đi bộ', hike: 'Đi bộ dốc', down: 'Chạy xuống', steepDown: 'Xuống dốc gắt' },
  en: { run: 'Run', mixed: 'Run/walk', hike: 'Power-hike', down: 'Downhill', steepDown: 'Steep descent' },
};
const KIND_LABELS = {
  vi: { overview: 'Tổng quan', feasibility: 'Lưu ý', pacing: 'Phân phối sức', climb: 'Leo dốc', descent: 'Xuống dốc', logistics: 'Tiếp tế', course: 'Cung đường', nutrition: 'Dinh dưỡng', training: 'Tập luyện' },
  en: { overview: 'Overview', feasibility: 'Warning', pacing: 'Pacing', climb: 'Climb', descent: 'Descent', logistics: 'Aid', course: 'Course', nutrition: 'Nutrition', training: 'Training' },
};
const RUNNER_FIELDS = ['rnWeight', 'rnPack', 'rnSex', 'rnAge', 'rnHrRest', 'rnHrMax', 'rnVo2', 'rnRefType', 'rnRefDist', 'rnRefKm', 'rnRefDplus', 'rnRefTime', 'rnCap', 'rnCapVal'];
const RUNNER_KEY = 'gca.runner.v1';
const ZONE_COLORS = ['#7d8a80', '#2fbf3a', '#d7f23a', '#ff8a12', '#ff4d4d'];

/**
 * Old free-text format ("21.1 1:50", "10k 48:00", "HM 1:50", "M 3:55") → structured reference, with the
 * distance-aware time parser. Kept to migrate saved profiles and for compatibility.
 */
export function parseRecent(text) {
  const m = String(text || '').trim().toLowerCase().replace(',', '.').match(/^(hm|half|m|marathon|fm|\d+(?:\.\d+)?)\s*(?:k|km)?\s+(.+)$/);
  if (!m) return null;
  const km = /^(hm|half)$/.test(m[1]) ? 21.0975 : /^(m|marathon|fm)$/.test(m[1]) ? 42.195 : +m[1];
  const sec = parseRaceTime(m[2], km, 'road');
  return km > 0 && sec > 0 ? { type: 'road', km, sec } : null;
}

const FIELDS = ['stTarget', 'stStart', 'stStopProfile', 'stLimit', 'stFatigue', 'stClimb', 'stDate', 'stTz', 'stTech', 'stCarbs', 'stFluid', 'stLang'];
const TYPE_LABELS = {
  vi: { water: 'Nước', aid: 'Tiếp tế', major: 'Trạm lớn' },
  en: { water: 'Water', aid: 'Aid', major: 'Major' },
};

/** "HH:MM" → minutes after start; cut-offs past midnight wrap to the next day. */
function minutesAfterStart(start, hhmm) {
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  if (!/^\d{1,2}:\d{2}$/.test(hhmm || '')) return null;
  let d = toMin(hhmm) - toMin(start || '00:00');
  if (d < 0) d += 1440;
  return d;
}

export class StrategyPanel {
  constructor() {
    this.cutoffs = {};      // station name → "HH:MM"
    this.types = {};        // station name → water | aid | major
    this.stopMin = {};      // station name → minutes override
    this.legTimes = {};     // leg key → 'h:mm' fixed moving time
    this.weather = null;    // {source, date, points} from Open-Meteo
    this.analysis = null;
    this.plan = null;
    this.targetAuto = true;   // target filled by the app (recommendation); typing a target turns this off
    $('stTarget').addEventListener('input', () => { this.targetAuto = false; });
    FIELDS.forEach(id => $(id).addEventListener('input', () => this.update()));
    $('strategyPanel').addEventListener('click', (e) => {
      const pc = e.target.closest && e.target.closest('[data-poster-climb]');
      if (pc && this.onPickClimb) { this.onPickClimb(+pc.dataset.posterClimb); return; }
      const b = e.target.closest && e.target.closest('[data-use-target]');
      if (!b) return;
      $('stTarget').value = fmtDuration(+b.dataset.useTarget);
      this.targetAuto = false; this.update();
      $('stTarget').scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    this.#loadRunner();
    // "how was this simulated?" tooltips on the summary cards (hover, focus or tap)
    this.exTip = document.createElement('div'); this.exTip.className = 'ex-tip'; this.exTip.hidden = true; document.body.appendChild(this.exTip);
    const cardEx = (e) => {
      const c = e.target.closest && e.target.closest('#stSummary .card');
      if (!c || !this.explains || !this.explains[c.dataset.ex]) return;
      showExplain(this.exTip, this.explains[c.dataset.ex], c.getBoundingClientRect());
    };
    $('stSummary').addEventListener('mouseover', cardEx);
    $('stSummary').addEventListener('focusin', cardEx);
    $('stSummary').addEventListener('click', cardEx);
    $('stSummary').addEventListener('mouseleave', () => { this.exTip.hidden = true; });
    $('stSummary').addEventListener('focusout', () => { this.exTip.hidden = true; });
    document.addEventListener('scroll', () => { this.exTip.hidden = true; }, { passive: true });
    RUNNER_FIELDS.forEach(id => $(id).addEventListener('input', () => {
      $('rnCapValWrap').hidden = $('rnCap').value !== 'custom';
      this.#syncRefFields();
      this.#saveRunner(); this.update();
    }));
    $('stExportBtn').addEventListener('click', () => this.exportAs($('stExportFmt').value));
    $('stWeatherBtn').addEventListener('click', () => this.loadWeather());
    ['rdStation', 'rdTime'].forEach(id => $(id).addEventListener('input', () => this.#renderRaceDay()));
    $('stDate').addEventListener('change', () => { this.weather = null; });
    $('stLegs').addEventListener('input', (e) => {
      const st = e.target.dataset.station;
      if (!st) return;
      if (e.target.dataset.field === 'cutoff') { this.cutoffs[st] = e.target.value; this.#renderMargins(); return; }
      if (e.target.dataset.field === 'type') this.types[st] = e.target.value;
      if (e.target.dataset.field === 'stop') this.stopMin[st] = e.target.value.replace(',', '.');
      if (e.target.dataset.field === 'moving') this.legTimes[st] = e.target.value;
      this.#keepFocus(() => this.update());
    });
    const cv = $('stChart');
    cv.addEventListener('mousemove', (e) => this.#hover(e));
    cv.addEventListener('mouseleave', () => { $('stTip').hidden = true; this.exTip.hidden = true; });
    window.addEventListener('resize', () => this.#drawChart());
  }

  /** New course loaded / re-analysed. Suggest a round target if the field is empty. */
  setAnalysis(analysis, points = null) {
    this.analysis = analysis;
    this.points = points;   // original GPX points, for an exact GPX export
    if (!analysis.hasElevation) { $('strategyPanel').hidden = true; return; }
    $('strategyPanel').hidden = false;
    $('stTz').placeholder = String(guessUtcOffset(analysis.profile.lon[0]));
    this.recKey = null;
    if (!$('stTarget').value || this.targetAuto) {
      // default before any fitness data: flat-equivalent 8:00/km, rounded to the next half hour
      const est = planRace(analysis, { flatPaceSec: 480, stopSec: 120 }).summary.finishSec;
      $('stTarget').value = fmtDuration(Math.ceil(est / 1800) * 1800);
      this.targetAuto = true;
    }
    this.update();
  }

  options() {
    return {
      targetSec: parseDuration($('stTarget').value),
      startTime: $('stStart').value || STRATEGY_DEFAULTS.startTime,
      stopProfile: $('stStopProfile').value,
      stationTypes: this.types,
      stopMinutes: Object.fromEntries(Object.entries(this.stopMin).filter(([, v]) => v !== '' && isFinite(+v))),
      timeLimitSec: parseDuration($('stLimit').value) || null,
      fatigue: (+$('stFatigue').value || 0) / 100,
      technicality: $('stTech').value,
      carbsPerHour: +$('stCarbs').value || 0,
      fluidPerHour: +$('stFluid').value || 0,
      lang: $('stLang').value,
      climbEffort: +$('stClimb').value || 0,
      legTimes: Object.fromEntries(Object.entries(this.legTimes).map(([k, v]) => [k, parseDuration(v)]).filter(([, v]) => v > 0)),
      date: $('stDate').value || null,
      utcOffset: $('stTz').value === '' ? null : +$('stTz').value,
      weather: this.weather && this.weather.date && this.weather.forDate === $('stDate').value ? this.weather.points : null,
      weatherMeta: this.weather ? { kind: this.weather.source, date: this.weather.date } : null,
      runner: this.#runner(),
      hrCap: $('rnCap').value === 'auto' ? 'auto' : $('rnCap').value === 'custom' && +$('rnCapVal').value > 0 ? +$('rnCapVal').value : null,
    };
  }

  #runner() {
    const n = (id) => ($(id).value === '' ? null : +$(id).value);
    const r = { weightKg: n('rnWeight'), packKg: n('rnPack') ?? 0, sex: $('rnSex').value || null, age: n('rnAge'), hrRest: n('rnHrRest'), hrMax: n('rnHrMax'), vo2max: n('rnVo2'), recent: this.#reference() };
    return r.weightKg || r.age || r.hrRest || r.hrMax || r.vo2max || r.recent ? r : null;
  }

  /** Structured reference race from the form: { type, km, dplus, sec } or null. */
  #reference() {
    const type = $('rnRefType').value;
    if (!type) return null;
    const km = type === 'trail' || $('rnRefDist').value === 'custom' ? +$('rnRefKm').value : +$('rnRefDist').value;
    const dplus = type === 'trail' ? +$('rnRefDplus').value || 0 : 0;
    const sec = parseRaceTime($('rnRefTime').value, km, type);
    return { type, km, dplus, sec: Number.isFinite(sec) ? sec : NaN, text: $('rnRefTime').value };
  }

  /** Show only the fields the chosen race type needs, and the right time placeholder. */
  #syncRefFields() {
    const type = $('rnRefType').value, custom = $('rnRefDist').value === 'custom';
    $('rnRefDistWrap').hidden = type !== 'road';
    $('rnRefKmWrap').hidden = !(type === 'trail' || (type === 'road' && custom));
    $('rnRefDplusWrap').hidden = type !== 'trail';
    $('rnRefTime').disabled = !type;
    const km = type === 'trail' || custom ? +$('rnRefKm').value : +$('rnRefDist').value;
    $('rnRefTime').placeholder = type === 'trail' ? '4:30:00' : km && km < 21 ? '0:48:00' : km >= 42 ? '3:55:00' : '1:50:00';
  }

  /** Live confirmation of the reference race, or what is wrong with it. */
  #renderRefOut(runner) {
    const out = $('rnRefOut'), en = $('stLang').value === 'en', ref = this.#reference();
    if (!ref || (!ref.text && !ref.km)) { out.innerHTML = ''; out.className = 'ref-out'; return; }
    if (!$('rnRefTime').value.trim()) { out.innerHTML = en ? 'Enter the finish time, e.g. 0:48:00 or 48:00 for a 10 km.' : 'Nhập thời gian về đích, ví dụ 0:48:00 hoặc 48:00 cho 10 km.'; out.className = 'ref-out'; return; }
    const c = checkReference(ref);
    const msg = {
      distance: en ? 'Enter the race distance.' : 'Nhập cự ly của giải.',
      time: en ? 'Time not readable: use h:mm:ss, e.g. 1:50:00 (or 48:00 for minutes:seconds).' : 'Không đọc được thời gian: nhập dạng h:mm:ss, ví dụ 1:50:00 (hoặc 48:00 cho phút:giây).',
      dplus: en ? 'Enter the race D+.' : 'Nhập tổng leo D+ của giải.',
      pace: (p) => (en ? `Pace ${fmtPace(p)}/km is not realistic for this distance: check the time.` : `Pace ${fmtPace(p)}/km không hợp lý với cự ly này: kiểm tra lại thời gian.`),
      range: en ? 'This result gives a VO2max outside 20–85: check distance, D+ and time.' : 'Kết quả này cho VO2max ngoài khoảng 20–85: kiểm tra lại cự ly, D+ và thời gian.',
    };
    runner = runner || this.recRunner;
    const err = !c.ok ? c.error : runner ? runner.recentError : 'range';
    if (err) {
      out.className = 'ref-out bad';
      out.textContent = typeof msg[err] === 'function' ? msg[err](c.paceSec || ref.sec / ref.km) : msg[err];
      return;
    }
    const v = runner && runner.vo2max && (runner.vo2Source === 'race' || runner.vo2Source === 'trail') ? runner.vo2max : null;
    const how = ref.type === 'trail' ? (en ? 'calibrated with this model on a course of the same km and D+' : 'hiệu chỉnh bằng mô hình của App trên cung đường cùng km và D+') : 'Daniels VDOT';
    out.className = 'ref-out good';
    out.innerHTML = `✓ ${ref.km.toFixed(ref.km % 1 ? 1 : 0)} km${ref.type === 'trail' ? ` · +${Math.round(ref.dplus)} m` : ''} · ${fmtDuration(ref.sec, true)} · ${fmtPace(ref.sec / ref.km)}/km`
      + (v ? ` → <b>VO2max ${v.toFixed(1)}</b> <span class="hint">(${how})</span>` : (runner && runner.vo2Source === 'given' ? (en ? ' (not used: your VO2max entry takes priority)' : ' (chưa dùng: VO2max bạn nhập được ưu tiên)') : ''));
  }

  #loadRunner() {
    try {
      const v = JSON.parse(localStorage.getItem(RUNNER_KEY) || 'null');
      if (v) RUNNER_FIELDS.forEach(id => { if (v[id] != null) $(id).value = v[id]; });
      if (v && v.rnRecent && !v.rnRefType) {           // migrate the old free-text field
        const old = parseRecent(v.rnRecent);
        if (old) {
          $('rnRefType').value = 'road';
          const preset = RACE_PRESETS.find(p => Math.abs(p.km - old.km) < 0.15);
          $('rnRefDist').value = preset ? String(preset.km) : 'custom';
          if (!preset) $('rnRefKm').value = old.km;
          $('rnRefTime').value = fmtDuration(old.sec, true);
        }
      }
      if (v && Object.values(v).some(x => x !== '' && x != null)) $('rnBox').open = true;
    } catch { /* storage unavailable */ }
    $('rnCapValWrap').hidden = $('rnCap').value !== 'custom';
    this.#syncRefFields();
  }

  #saveRunner() {
    try { localStorage.setItem(RUNNER_KEY, JSON.stringify(Object.fromEntries(RUNNER_FIELDS.map(id => [id, $(id).value])))); } catch { /* ignore */ }
  }

  /** Improvement plan when the target is faster than the recommendation; computed after the plan renders. */
  #scheduleImprove(o, rec) {
    clearTimeout(this.impTimer);
    const box = $('stImprove');
    if (!rec || !(o.targetSec > 0) || (rec.sec - o.targetSec) / rec.sec < 0.02) { renderImprove(box, { lang: o.lang, plan: null }); this.impKey = null; return; }
    const key = JSON.stringify([o.targetSec, this.recKey, o.date]);
    if (key === this.impKey) return;
    renderImprove(box, { lang: o.lang, computing: true });
    this.impTimer = setTimeout(() => {
      let plan = null;
      try { plan = improvementPlan(this.analysis, { ...o, legTimes: {}, hrCap: null, weather: null }, { today: new Date().toISOString().slice(0, 10) }); } catch (err) { console.warn('[gca] improvement plan', err); }
      this.impKey = key;
      renderImprove(box, { lang: o.lang, plan });
    }, 250);
  }

  #renderRunnerInfo() {
    this.#renderRefOut(this.plan.physio && this.plan.physio.runner);
    const ph = this.plan.physio, en = this.plan.options.lang === 'en', box = $('rnInfo');
    if (!ph) { box.innerHTML = en ? 'Enter at least weight, resting HR + age, VO2max or a recent race.' : 'Nhập ít nhất cân nặng, HR nghỉ + tuổi, VO2max hoặc một thành tích gần đây.'; return; }
    const r = ph.runner, parts = [];
    const src = { given: en ? 'entered' : 'bạn nhập', age: en ? '208 − 0.7 × age' : '208 − 0.7 × tuổi', 'age-f': en ? '206 − 0.88 × age, women' : '206 − 0.88 × tuổi, nữ', race: en ? 'from your road race (Daniels VDOT)' : 'từ thành tích đường nhựa (Daniels VDOT)', trail: en ? 'from your trail race, calibrated with the model' : 'từ thành tích trail, hiệu chỉnh bằng mô hình', hr: en ? '15.3 × HRmax / HRrest, rough' : '15.3 × HRmax / HRnghỉ, ước lượng thô' };
    if (r.hrMax) parts.push(`HR max ${r.hrMax} (${src[r.hrMaxSource]})`);
    if (r.vo2max) parts.push(`VO2max ${r.vo2max.toFixed(1)} (${src[r.vo2Source]})`);
    if (!r.hasHR) parts.push(en ? 'add resting HR and max HR (or age) for heart-rate estimates' : 'thêm HR nghỉ và HR max (hoặc tuổi) để ước tính nhịp tim');
    if (!r.hasFitness) parts.push(en ? 'add VO2max or a recent race for the fitness estimate' : 'thêm VO2max hoặc thành tích để ước tính theo thể lực');
    let zones = '';
    if (ph.zones) zones = '<div class="zones">' + ph.zones.map((z, k) => `<span style="flex:${Math.max(0.0001, z.share)};background:${ZONE_COLORS[k]}" title="Z${z.z} ${z.lo}–${z.hi} bpm · ${Math.round(z.share * 100)}%"></span>`).join('') + '</div>'
      + '<div class="zone-legend">' + ph.zones.map((z, k) => `<span><i style="background:${ZONE_COLORS[k]}"></i>Z${z.z} ${z.lo}–${z.hi} · ${Math.round(z.share * 100)}%</span>`).join('') + '</div>';
    box.innerHTML = esc(parts.join(' · ')) + zones;
  }

  /** Step 2: finish time the runner's fitness supports (with a range), cached by its inputs. */
  #recommend(o) {
    const runner = resolveRunner(o.runner);
    this.recRunner = runner;
    // recommend only from a measured basis: your VO2max or a valid reference race (not the HR-only estimate)
    if (!runner || !runner.hasFitness || runner.vo2Source === 'hr') return (this.rec = null);
    const base = { ...o, targetSec: null, legTimes: {}, hrCap: null, weather: null, date: null };
    const key = JSON.stringify([base, this.analysis.totalKm, this.analysis.ascent]);
    if (key === this.recKey) return this.rec;
    this.recKey = key;
    const sec = predictFinish(this.analysis, base);
    this.rec = sec ? { sec, lo: predictFinish(this.analysis, { ...base, holdShift: 0.03 }) || sec, hi: predictFinish(this.analysis, { ...base, holdShift: -0.03 }) || sec, runner } : null;
    return this.rec;
  }

  update() {
    if (!this.analysis || !this.analysis.hasElevation) return;
    let o = this.options();
    const rec = this.#recommend(o);
    if (rec && this.targetAuto) {          // recommend first: the plan starts from what your fitness supports
      $('stTarget').value = fmtDuration(roundUp5(rec.sec));
      o = this.options();
    }
    renderRecommend($('stRecommend'), { lang: o.lang, rec, runner: rec ? rec.runner : this.recRunner, analysis: this.analysis, stopProfile: o.stopProfile, targetSec: o.targetSec, targetAuto: this.targetAuto });
    this.#scheduleImprove(o, rec);
    if (!(o.targetSec > 0)) { $('stTarget').setCustomValidity('9:00, 9h30, sub 10'); return; }
    $('stTarget').setCustomValidity('');
    try {
      this.plan = planRace(this.analysis, o);
      if (this.errorShown) { status(''); this.errorShown = false; }
    } catch (err) {
      const short = /shorter than the aid-station stops/.test(err.message);
      status(o.lang === 'en' ? 'Strategy: ' + err.message
        : 'Chiến thuật: ' + (short ? 'mục tiêu ngắn hơn tổng thời gian dừng ở các trạm.' : err.message), true);
      this.errorShown = true;
      return;
    }
    this.#renderSummary();
    this.#renderRunnerInfo();
    this.#renderAdvice();
    this.#renderLegs();
    this.#renderClimbs();
    this.#renderSplits();
    this.#renderLegend();
    this.#renderRaceDayStations();
    this.#renderRaceDay();
    this.#drawChart();
    if (this.onPlan) this.onPlan(this.plan, { gelCarbs: +$('stGel').value || 25 });
  }

  /** Re-render the leg table without losing the field being edited. */
  #keepFocus(fn) {
    const a = document.activeElement, key = a && a.dataset && a.dataset.station ? [a.dataset.station, a.dataset.field] : null;
    const pos = a && typeof a.selectionStart === 'number' ? a.selectionStart : null;
    fn();
    if (!key) return;
    const el = document.querySelector(`#stLegs [data-station="${CSS.escape(key[0])}"][data-field="${key[1]}"]`);
    if (el) { el.focus(); if (pos !== null && el.setSelectionRange) try { el.setSelectionRange(pos, pos); } catch { /* select */ } }
  }

  // ------------------------------------------------------------ rendering
  #renderSummary() {
    const s = this.plan.summary, o = this.plan.options, en = o.lang === 'en';
    const cards = [
      [fmtDuration(s.finishSec), en ? 'Finish time' : 'Thời gian về đích', 'finish'],
      [s.finishClock, en ? 'Finish clock' : 'Giờ về đích', 'clock'],
      [fmtPace(s.flatPaceSec) + '<small>/km</small>', en ? 'Flat-equivalent pace' : 'Pace quy đổi đường bằng', 'flat'],
      [fmtPace(s.avgPaceSec) + '<small>/km</small>', en ? 'Avg moving pace' : 'Pace di chuyển TB', 'avg'],
      [fmtPace(s.effortPaceSec) + '<small>/km-e</small>', `${en ? 'Per km-effort' : 'Pace km-effort'} (${s.kmEffort.toFixed(1)})`, 'eff'],
      [fmtDuration(s.movingSec) + ' + ' + fmtDuration(s.stopsSec), en ? `Moving + stops (${s.aidCount} aid, ${(s.stopShare * 100).toFixed(1)}%)` : `Di chuyển + dừng (${s.aidCount} trạm, ${(s.stopShare * 100).toFixed(1)}%)`, 'stops'],
    ];
    if (this.plan.daylight) {
      const c = this.plan.daylight.clocks;
      cards.push([`${c.sunrise} · ${c.sunset}`, en ? `Sunrise · sunset (UTC${this.plan.daylight.utcOffset >= 0 ? '+' : ''}${this.plan.daylight.utcOffset})` : `Mặt trời mọc · lặn (UTC${this.plan.daylight.utcOffset >= 0 ? '+' : ''}${this.plan.daylight.utcOffset})`, 'sun']);
    }
    const ph = this.plan.physio;
    if (ph && ph.predictedSec) cards.push([fmtDuration(ph.predictedSec), en ? 'Fitness-based estimate' : 'Ước tính theo thể lực', 'fit']);
    if (ph && ph.hrAvg) cards.push([`${ph.hrAvg}<small>bpm</small>`, ph.capBpm ? (en ? `Avg HR · cap ${ph.capBpm}` : `HR TB · giới hạn ${ph.capBpm}`) : (en ? 'Estimated avg HR' : 'HR trung bình dự kiến'), 'hr']);
    if (ph && ph.kcal) cards.push([`${Math.round(ph.kcal).toLocaleString(en ? 'en-US' : 'vi-VN')}<small>kcal</small>`, en ? `Energy (${Math.round(ph.kcalPerHour)}/h)` : `Năng lượng (${Math.round(ph.kcalPerHour)}/giờ)`, 'kcal']);
    if (s.limitMarginSec != null) {
      cards.push([(s.limitMarginSec < 0 ? '−' : '+') + fmtDuration(Math.abs(s.limitMarginSec)), en ? `vs limit ${fmtDuration(o.timeLimitSec)}` : `So với giới hạn ${fmtDuration(o.timeLimitSec)}`, 'limit']);
    }
    this.explains = explainSummary(this.plan, this.analysis);
    $('stSummary').innerHTML = cards.map(([v, k, key]) => `<div class="card${this.explains[key] ? ' has-ex' : ''}" data-ex="${key}" tabindex="0"><div class="v">${v}</div><div class="k">${esc(k)}</div></div>`).join('');
  }

  #renderAdvice() {
    const lang = this.plan.options.lang, K = KIND_LABELS[lang] || KIND_LABELS.vi;
    $('stAdvice').innerHTML = this.plan.advice
      .map(a => `<li><span class="k ${a.kind}">${esc(K[a.kind] || a.kind)}</span>${esc(a.text)}</li>`).join('');
  }

  #modeBar(modeSec) {
    const total = Object.values(modeSec).reduce((a, b) => a + b, 0) || 1;
    const lab = MODE_LABELS[this.plan.options.lang] || MODE_LABELS.vi;
    const title = Object.entries(modeSec).filter(([, v]) => v > 0)
      .map(([k, v]) => `${lab[k]} ${Math.round(v / total * 100)}%`).join(' · ');
    return `<span class="modebar" title="${esc(title)}">${Object.entries(modeSec)
      .map(([k, v]) => `<i style="width:${(v / total * 100).toFixed(1)}%;background:${MODE_COLORS[k]}"></i>`).join('')}</span>`;
  }

  #renderLegs() {
    const en = this.plan.options.lang === 'en';
    const head = en
      ? ['Leg', 'Km', 'D+ / D−', 'Moving (edit = lock)', 'Pace', 'Terrain', 'Arrive', 'Station', 'Stop (min)', 'Cut-off', 'Margin', 'Carry (fluid · carbs)']
      : ['Chặng', 'Km', 'D+ / D−', 'Di chuyển (sửa = khóa)', 'Pace', 'Địa hình', 'Đến lúc', 'Loại trạm', 'Dừng (phút)', 'Cut-off', 'Dư', 'Mang theo (nước · carb)'];
    const legHr = this.plan.legs.some(l => l.hr);
    if (legHr) head.push(en ? 'HR avg' : 'HR TB');
    if (this.plan.weather) head.push(en ? 'Weather' : 'Thời tiết');
    const TL = TYPE_LABELS[this.plan.options.lang] || TYPE_LABELS.vi;
    const wx = (w) => (w ? `<span class="wx">${w.tempC != null ? Math.round(w.tempC) + '°' : ''}${w.apparentC != null && Math.abs(w.apparentC - w.tempC) >= 2 ? ` (${Math.round(w.apparentC)}°)` : ''}${w.precipProb != null ? ` · ☔${Math.round(w.precipProb)}%` : w.precipMm ? ` · ☔${w.precipMm} mm` : ''}${w.windKmh != null ? ` · ${Math.round(w.windKmh)} km/h` : ''}</span>` : '');
    const rows = this.plan.legs.map((l) => `<tr class="${l.locked ? 'locked' : ''}">
      <td>${esc(l.from)} → <b>${esc(l.to)}</b></td>
      <td>${l.startKm.toFixed(1)}–${l.endKm.toFixed(1)}</td>
      <td>+${Math.round(l.up)} / −${Math.round(l.down)}</td>
      <td><input type="text" inputmode="numeric" class="leg-time" data-station="${esc(l.key)}" data-field="moving" placeholder="${fmtDuration(l.movingSec)}" value="${esc(this.legTimes[l.key] ?? '')}" title="${en ? 'Type a time to lock this leg; clear to unlock' : 'Nhập thời gian để khóa chặng; xóa để mở'}"></td>
      <td>${fmtPace(l.paceSec)}</td>
      <td>${this.#modeBar(l.modeSec)}</td>
      <td><b>${l.arriveClock}</b></td>
      <td>${l.stationType ? `<select data-station="${esc(l.to)}" data-field="type">${STATION_TYPES.map(t => `<option value="${t}"${t === l.stationType ? ' selected' : ''}>${TL[t]}</option>`).join('')}</select>` : ''}</td>
      <td>${l.stationType ? `<input type="text" inputmode="decimal" class="stop-min" data-station="${esc(l.to)}" data-field="stop" placeholder="${(l.stopSec / 60).toFixed(1)}" value="${esc(this.stopMin[l.to] ?? '')}">` : ''}</td>
      <td><input type="text" placeholder="hh:mm" data-station="${esc(l.to)}" data-field="cutoff" value="${esc(this.cutoffs[l.to] || '')}"></td>
      <td class="margin" data-station="${esc(l.to)}"></td>
      <td>${Math.ceil(l.fuel.fluidMl / 50) * 50} ml · ${Math.ceil(l.fuel.carbsG / 5) * 5} g</td>
      ${legHr ? `<td>${l.hr ? l.hr.avg : ''}</td>` : ''}
      ${this.plan.weather ? `<td>${wx(l.weather)}</td>` : ''}
    </tr>`).join('');
    $('stLegs').innerHTML = `<thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody>`;
    this.#renderMargins();
  }

  #renderMargins() {
    const start = this.plan.options.startTime;
    document.querySelectorAll('#stLegs td.margin').forEach((td) => {
      const leg = this.plan.legs.find(l => l.to === td.dataset.station);
      const cut = minutesAfterStart(start, this.cutoffs[td.dataset.station]);
      if (cut === null || !leg) { td.textContent = ''; td.className = 'margin'; return; }
      const margin = cut - leg.arriveSec / 60;
      td.textContent = `${margin >= 0 ? '+' : '−'}${fmtDuration(Math.abs(margin) * 60)}`;
      td.className = 'margin ' + (margin < 0 ? 'margin-bad' : margin < 20 ? 'margin-warn' : 'margin-ok');
    });
  }

  #renderClimbs() {
    const lab = MODE_LABELS[this.plan.options.lang] || MODE_LABELS.vi, en = this.plan.options.lang === 'en';
    const head = en ? ['#', 'Km', 'Gain', 'Avg', 'Time', 'Climb rate', 'How', 'Starts at']
      : ['#', 'Km', 'Leo', 'Dốc TB', 'Thời gian', 'Tốc độ leo', 'Cách đi', 'Bắt đầu'];
    const hasHr = this.plan.climbs.some(c => c.hr);
    if (hasHr) head.push(en ? 'HR avg / max' : 'HR TB / max');
    head.push('');
    const rows = this.plan.climbs.map(c => `<tr>
      <td>${c.rank}</td><td>${c.startKm.toFixed(1)}–${c.endKm.toFixed(1)}</td><td>+${Math.round(c.gain)} m</td>
      <td>${Math.abs(c.avgGrade).toFixed(1)}%</td><td>${fmtDuration(c.sec)}</td><td>${Math.round(c.vam)} m/h</td>
      <td><span class="gbar" style="background:${MODE_COLORS[c.mode]}"></span>${lab[c.mode]}</td><td>${c.arriveClock}</td>${hasHr ? `<td>${c.hr ? `${c.hr.avg} / ${c.hr.max}` : ''}</td>` : ''}
      <td><button type="button" class="btn small ghost" data-poster-climb="${c.startKm}" title="${en ? 'Show this climb on the poster, with its plan' : 'Đưa dốc này lên poster, kèm chiến thuật'}">🖼 Poster</button></td></tr>`).join('');
    $('stClimbs').innerHTML = `<thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody>`;
  }

  #renderSplits() {
    const en = this.plan.options.lang === 'en', start = this.plan.options.startTime;
    const head = en ? ['Km', 'D+ / D−', 'Split', 'Pace', 'Elapsed', 'Clock'] : ['Km', 'D+ / D−', 'Thời gian', 'Pace', 'Tổng', 'Giờ'];
    const rows = this.plan.splits.map(s => `<tr><td>${s.km}</td><td>+${Math.round(s.up)} / −${Math.round(s.down)}</td>
      <td>${fmtDuration(s.sec, true).replace(/^0:/, '')}</td><td>${fmtPace(s.paceSec)}</td>
      <td>${fmtDuration(s.elapsedSec)}</td><td>${fmtClock(start, s.elapsedSec)}</td></tr>`).join('');
    $('stSplits').innerHTML = `<thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody>`;
  }

  #renderLegend() {
    const lab = MODE_LABELS[this.plan.options.lang] || MODE_LABELS.vi;
    const share = this.plan.summary.modeShare;
    $('stLegend').innerHTML = Object.keys(MODE_COLORS)
      .map(k => `<span><i style="background:${MODE_COLORS[k]}"></i>${lab[k]} ${Math.round(share[k] * 100)}%</span>`).join('');
  }

  async loadWeather() {
    const en = $('stLang').value === 'en';
    if (!this.plan || !$('stDate').value) { status(en ? 'Set the race date first.' : 'Hãy chọn ngày đua trước.', true); return; }
    const btn = $('stWeatherBtn'); btn.disabled = true; btn.textContent = '…';
    try {
      const w = await fetchLegWeather(this.analysis, this.plan);
      this.weather = { ...w, forDate: $('stDate').value };
      if ($('stTz').value === '' && Number.isFinite(w.utcOffset)) $('stTz').value = String(w.utcOffset);
      status('');
      this.update();
    } catch (err) {
      status((en ? 'Weather unavailable: ' : 'Không lấy được thời tiết: ') + err.message, true);
    } finally {
      btn.disabled = false; btn.textContent = en ? 'Get weather' : 'Lấy thời tiết';
    }
  }

  #renderRaceDayStations() {
    const sel = $('rdStation'), keep = sel.value;
    sel.innerHTML = this.plan.legs.map(l => `<option value="${esc(l.key)}">${esc(l.to)} · km ${l.endKm.toFixed(1)} · ${l.arriveClock}</option>`).join('');
    if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
  }

  /** Race day: actual arrival at a station → ahead/behind and new ETAs. */
  #renderRaceDay() {
    const out = $('rdOut'), en = this.plan.options.lang === 'en';
    const sec = elapsedFromClock(this.plan.options.startTime, $('rdTime').value);
    if (!this.plan || !Number.isFinite(sec)) { out.innerHTML = ''; return; }
    const p = projectFromCheckpoint(this.plan, $('rdStation').value, sec);
    const d = p.deltaSec, cls = d <= 60 ? 'ahead' : 'behind';
    const fmtD = (x) => `${x <= 0 ? '−' : '+'}${fmtDuration(Math.abs(x))}`;
    const head = en ? ['Station', 'Plan', 'New ETA', 'vs plan', 'Cut-off'] : ['Trạm', 'Kế hoạch', 'Dự kiến mới', 'Lệch', 'Cut-off'];
    const rows = p.rows.map(r => {
      const cut = minutesAfterStart(this.plan.options.startTime, this.cutoffs[r.name]);
      const m = cut === null ? null : cut - r.projectedSec / 60;
      return `<tr><td><b>${esc(r.name)}</b></td><td>${r.plannedClock}</td><td><b>${r.projectedClock}</b></td>
        <td class="${r.deltaSec <= 60 ? 'ahead' : 'behind'}">${fmtD(r.deltaSec)}</td>
        <td class="${m === null ? '' : m < 0 ? 'late' : m < 20 ? 'behind' : 'ahead'}">${m === null ? '' : `${esc(this.cutoffs[r.name])} (${m >= 0 ? '+' : '−'}${fmtDuration(Math.abs(m) * 60)})`}</td></tr>`;
    }).join('');
    const limit = p.limitMarginSec == null ? '' : ` · ${en ? 'limit' : 'giới hạn'} ${p.limitMarginSec >= 0 ? '+' : '−'}${fmtDuration(Math.abs(p.limitMarginSec))}`;
    out.innerHTML = `<div class="rd-sum ${cls}">${esc(p.name)}: ${d <= 0 ? (en ? 'ahead' : 'sớm') : (en ? 'behind' : 'chậm')} ${fmtDuration(Math.abs(d))} · ${en ? 'pace' : 'tốc độ'} ×${p.ratio.toFixed(2)} · ${en ? 'finish' : 'về đích'} ~${p.finishClock}${limit}</div>
      <div class="table-wrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  // ---------------------------------------------------------------- chart
  #drawChart() {
    if (!this.plan) return;
    const { ctx, W, H } = hiDpiContext($('stChart'));
    const ph = this.plan.physio, showHr = !!(ph && ph.hrAvg);
    const pad = { l: 46, r: showHr ? 40 : 12, t: 30, b: 24 };
    const prof = this.analysis.profile, e = prof.eleSmooth, L = prof.total;
    const plan = this.plan;
    // display bins (~150 across the course): time-weighted pace, dominant mode
    const per = Math.max(1, Math.round(plan.bins.length / 150));
    const disp = [];
    for (let k = 0; k < plan.bins.length; k += per) {
      const grp = plan.bins.slice(k, k + per);
      const sec = grp.reduce((t, bn) => t + bn.sec, 0), len = grp.reduce((t, bn) => t + bn.endM - bn.startM, 0);
      const byMode = {};
      grp.forEach(bn => { byMode[bn.mode] = (byMode[bn.mode] || 0) + bn.sec; });
      disp.push({ startM: grp[0].startM, endM: grp[grp.length - 1].endM, paceSec: sec / (len / 1000),
        mode: Object.entries(byMode).sort((p, q) => q[1] - p[1])[0][0] });
    }
    const sorted = disp.map(d => d.paceSec).sort((p, q) => p - q);
    const pMin = sorted[Math.floor(sorted.length * 0.02)], pMax = sorted[Math.floor(sorted.length * 0.98)];
    const pLo = Math.floor(pMin / 60) * 60, pHi = Math.ceil(pMax / 60) * 60;
    const x = (m) => pad.l + m / L * (W - pad.l - pad.r);
    const yPace = (p) => pad.t + (Math.min(pHi, Math.max(pLo, p)) - pLo) / (pHi - pLo) * (H - pad.t - pad.b) * 0.78;
    const eMin = this.analysis.minEle, eMax = this.analysis.maxEle;
    const yEle = (v) => H - pad.b - (v - eMin) / Math.max(1, eMax - eMin) * (H - pad.t - pad.b) * 0.5;
    this.chartGeom = { x, pad, W, L };

    // elevation silhouette
    ctx.fillStyle = 'rgba(143,154,146,0.22)';
    ctx.beginPath(); ctx.moveTo(x(0), H - pad.b);
    for (let i = 0; i < e.length; i += 2) ctx.lineTo(x(prof.dist[i]), yEle(e[i]));
    ctx.lineTo(x(L), H - pad.b); ctx.closePath(); ctx.fill();

    // pace grid (faster = higher)
    ctx.font = '11px system-ui'; ctx.fillStyle = '#8f9a92'; ctx.strokeStyle = '#2a312c'; ctx.lineWidth = 1; ctx.textAlign = 'right';
    const stepP = (pHi - pLo) / 60 > 12 ? 300 : 120;
    for (let p = pLo; p <= pHi; p += stepP) {
      ctx.beginPath(); ctx.moveTo(pad.l, yPace(p)); ctx.lineTo(W - pad.r, yPace(p)); ctx.stroke();
      ctx.fillText(fmtPace(p), pad.l - 6, yPace(p) + 4);
    }
    ctx.textAlign = 'center';
    for (let k = 0; k <= L / 1000; k += 5) ctx.fillText(String(k), x(k * 1000), H - 7);

    // pace as a continuous step line coloured by mode (faster = higher)
    ctx.lineWidth = 3; ctx.lineJoin = 'round';
    disp.forEach((d, k) => {
      const prev = disp[k - 1];
      ctx.strokeStyle = MODE_COLORS[d.mode];
      ctx.beginPath();
      ctx.moveTo(x(d.startM), prev ? yPace(prev.paceSec) : yPace(d.paceSec));
      ctx.lineTo(x(d.startM), yPace(d.paceSec));
      ctx.lineTo(x(d.endM), yPace(d.paceSec));
      ctx.stroke();
    });
    // estimated heart rate (right axis), and the cap
    if (showHr) {
      const r = ph.runner, hrs = plan.bins.map(b => b.hr).filter(Boolean);
      const hLo = Math.floor((Math.min(...hrs, ph.capBpm || 999) - 10) / 10) * 10, hHi = Math.ceil((Math.max(...hrs, ph.capBpm || 0) + 5) / 10) * 10;
      const yHr = (v) => pad.t + (1 - (v - hLo) / Math.max(1, hHi - hLo)) * (H - pad.t - pad.b) * 0.78;
      ctx.font = '11px system-ui'; ctx.fillStyle = '#ff7aa2'; ctx.textAlign = 'left';
      for (let v = hLo; v <= hHi; v += 10) ctx.fillText(String(v), W - pad.r + 6, yHr(v) + 4);
      if (ph.capBpm) {
        ctx.strokeStyle = 'rgba(255,122,162,0.7)'; ctx.setLineDash([6, 4]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(pad.l, yHr(ph.capBpm)); ctx.lineTo(W - pad.r, yHr(ph.capBpm)); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillText(`cap ${ph.capBpm}`, pad.l + 4, yHr(ph.capBpm) - 4);
      }
      ctx.strokeStyle = '#ff7aa2'; ctx.lineWidth = 1.5; ctx.beginPath();
      disp.forEach((d, k) => {
        const grp = plan.bins.filter(b => b.startM >= d.startM && b.endM <= d.endM + 1e-6);
        const t = grp.reduce((a, b) => a + b.sec, 0), hr = grp.reduce((a, b) => a + (b.hr || r.hrRest) * b.sec, 0) / Math.max(1, t);
        if (k) ctx.lineTo(x(d.startM), yHr(hr)); else ctx.moveTo(x(d.startM), yHr(hr));
        ctx.lineTo(x(d.endM), yHr(hr));
      });
      ctx.stroke();
    }
    ctx.fillStyle = '#8f9a92'; ctx.font = '10px system-ui'; ctx.textAlign = 'left';
    ctx.fillText(this.plan.options.lang === 'en' ? (showHr ? 'planned pace (min/km) · HR (bpm, pink)' : 'planned pace (min/km)') : showHr ? 'pace kế hoạch (phút/km) · HR (bpm, hồng)' : 'pace kế hoạch (phút/km)', pad.l + 4, H - pad.b - 4);

    // aid stations with planned clock
    ctx.font = 'bold 11px system-ui';
    plan.legs.forEach((l, k) => {
      const xi = x(l.endKm * 1000);
      ctx.strokeStyle = 'rgba(215,242,58,0.55)'; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(xi, pad.t - 4); ctx.lineTo(xi, H - pad.b); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#d7f23a'; ctx.textAlign = k === plan.legs.length - 1 ? 'right' : 'center';
      ctx.fillText(`${l.to} ${l.arriveClock}`, Math.min(xi, W - pad.r), k % 2 ? pad.t - 16 : pad.t - 4);
    });
  }

  #hover(evt) {
    if (!this.plan || !this.chartGeom) return;
    const { x, pad, W, L } = this.chartGeom;
    const px = evt.clientX - $('stChart').getBoundingClientRect().left;
    const m = (px - pad.l) / (W - pad.l - pad.r) * L;
    const tip = $('stTip');
    if (m < 0 || m > L) { tip.hidden = true; return; }
    const b = this.plan.bins.find(bn => m >= bn.startM && m <= bn.endM) || this.plan.bins[this.plan.bins.length - 1];
    const lab = MODE_LABELS[this.plan.options.lang] || MODE_LABELS.vi;
    const el = this.plan.elapsedAt(m / 1000);
    tip.hidden = true;            // the explain box below replaces the one-line tip
    tip.style.left = x(m) + 'px';
    tip.style.top = '40px';
    tip.textContent = `km ${(m / 1000).toFixed(1)} · ${b.grade.toFixed(0)}% · ${lab[b.mode]} · ${fmtPace(b.paceSec)}/km${b.hr ? ` · ~${Math.round(b.hr)} bpm` : ''} · ${fmtClock(this.plan.options.startTime, el)} (${fmtDuration(el)})`;
    // full simulation of this section in the explain box, under the chart
    showExplain(this.exTip, explainBin(this.plan, b, (mm) => lab[mm]), { side: true, x: evt.clientX, y: evt.clientY });
  }

  // -------------------------------------------------------------- exports
  /** Plain snapshot of the current plan (what every export renders). */
  record() {
    return planRecord(this.analysis, this.plan, { cutoffs: this.cutoffs });
  }

  /** Chart as a PNG on the app's dark background (the canvas itself is transparent). */
  #chartPng() {
    const src = $('stChart'), c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#161a17'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, 0);
    return c.toDataURL('image/png');
  }

  /** Export the plan: pdf | gpx | md | json | csv | html | band. */
  exportAs(fmt) {
    if (!this.plan) return;
    if (fmt === 'band') { this.printBand(); return; }
    if (fmt === 'poster' || fmt === 'posters') { if (this.onPosterExport) this.onPosterExport(fmt, this.record()); return; }
    const rec = this.record();
    if (fmt === 'pdf' || fmt.startsWith('card-')) {
      const html = fmt === 'pdf'
        ? toHTML(rec, { chartPng: this.#chartPng(), autoPrint: true })
        : toRaceCardHTML(this.analysis, this.plan, rec, {
          size: fmt.slice(5), gelCarbs: +$('stGel').value || 25, autoPrint: true,
          fontBase: new URL('fonts/', location.href).href,
        });
      const w = window.open('', '_blank');
      if (w) { w.document.write(html); w.document.close(); return; }
      // pop-ups blocked: download the printable page instead
      downloadBlob(new Blob([html], { type: 'text/html' }), planFileStem(rec) + (fmt === 'pdf' ? '' : '_card') + '.html');
      status(rec.settings.lang === 'en' ? 'Pop-ups are blocked: downloaded the report as HTML — open it and print to PDF.'
        : 'Cửa sổ bật lên bị chặn: đã tải báo cáo dạng HTML — mở file và chọn In → Lưu PDF.', true);
      return;
    }
    const f = EXPORT_FORMATS[fmt];
    const text = exportPlan(fmt, this.analysis, this.plan, rec, fmt === 'html' ? { chartPng: this.#chartPng() } : fmt === 'gpx' ? { points: this.points } : {});
    downloadBlob(new Blob([text], { type: f.mime + ';charset=utf-8' }), `${planFileStem(rec)}.${f.ext}`);
  }

  /** Narrow printable pace band (cut out and tape to a pole / wrap on the wrist). */
  printBand() {
    if (!this.plan) return;
    const p = this.plan, o = p.options, en = o.lang === 'en';
    const rows = [`<tr><td>${en ? 'Start' : 'Xuất phát'}</td><td>0.0</td><td></td><td>${o.startTime}</td><td></td></tr>`,
      ...p.legs.map(l => `<tr><td>${esc(l.to)}</td><td>${l.endKm.toFixed(1)}</td><td>+${Math.round(l.up)}</td><td><b>${l.arriveClock}</b></td><td>${esc(this.cutoffs[l.to] || '')}</td></tr>`)].join('');
    const climbs = p.climbs.slice().sort((a, b) => b.fiets - a.fiets).slice(0, 4)
      .map(c => `<li>km ${c.startKm.toFixed(1)}: +${Math.round(c.gain)} m · ${fmtDuration(c.sec)}</li>`).join('');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Pace band</title><style>
      body{font:12px/1.3 "Barlow Condensed","Arial Narrow",sans-serif;margin:8mm}
      .band{width:62mm;border:1.5px solid #000;padding:3mm}
      h1{font-size:15px;margin:0 0 2mm}h2{font-size:12px;margin:2mm 0 1mm}
      table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #999;padding:1px 2px;text-align:left}
      th{font-size:10px}ul{margin:0;padding-left:4mm}
    </style></head><body><div class="band">
      <h1>${esc((this.analysis.name || '').toUpperCase())}</h1>
      <div>SUB ${fmtDuration(o.targetSec)} · ${en ? 'start' : 'xuất phát'} ${o.startTime} · ${en ? 'flat pace' : 'pace quy đổi'} ${fmtPace(p.summary.flatPaceSec)}</div>
      <table><tr><th>CP</th><th>km</th><th>D+</th><th>${en ? 'Plan' : 'Kế hoạch'}</th><th>Cut</th></tr>${rows}</table>
      <h2>${en ? 'Key climbs' : 'Dốc chính'}</h2><ul>${climbs}</ul>
    </div><script>window.onload=()=>window.print()<\/script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) { status(en ? 'Allow pop-ups to print the pace band.' : 'Hãy cho phép cửa sổ bật lên để in pace band.', true); return; }
    w.document.write(html);
    w.document.close();
  }
}
