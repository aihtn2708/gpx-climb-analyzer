/** App entry point: wires the analysis engine to the UI components. */
import { parseGPX, analyze, fetchDemElevation, segmentForRange, DemRateLimitError } from './core/index.js';
import { $, esc, status, downloadBlob, fileStem } from './ui/dom.js';
import { segmentLine } from './ui/format.js';
import { createStore } from './ui/store.js';
import { readOptions, includeDescents } from './ui/settings.js';
import { renderSummary, renderLegend } from './ui/summary.js';
import { SegmentTable } from './ui/segment-table.js';
import { ProfileChart } from './ui/profile-chart.js';
import { MapView } from './ui/map-view.js';
import { PosterPanel } from './ui/poster-panel.js';
import { StrategyPanel } from './ui/strategy-panel.js';
import { renderScience } from './ui/science.js';

/** Optional parts of the page must never stop GPX loading: run them guarded. */
function safe(name, fn) {
  try { return fn(); } catch (err) { console.warn(`[gca] ${name} disabled:`, err); return null; }
}

const SAMPLE_URL = 'samples/55km-prenn-trail-summit-2026.gpx';
const DEM_LABEL = 'Lấy độ cao từ DEM (Open-Meteo)';

const store = createStore({
  gpx: null,          // parsed GPX (points may be replaced by DEM elevations)
  origPoints: null,   // points as loaded, for re-fetching DEM
  eleSource: 'gpx',   // 'gpx' | 'dem'
  analysis: null,
  segs: [],           // climbs (+ descents when enabled)
  selected: null,
});

const select = (seg) => store.set({ selected: seg });

// ----------------------------------------------------------------- components
const table = new SegmentTable($('segTable'), select);
const map = new MapView($('map'), { onPick: select });
const chart = new ProfileChart($('profileCanvas'), $('profileTip'), { onPick: select, onHover: i => map.hover(i) });
const poster = safe('poster', () => new PosterPanel());
const strategy = safe('strategy', () => new StrategyPanel());

// ------------------------------------------------------------------- analysis
function run() {
  const { gpx, eleSource } = store.get();
  status('');
  const analysis = analyze(gpx, readOptions());
  const segs = analysis.climbs.concat(includeDescents() ? analysis.descents : []);

  $('results').hidden = false;
  $('eleSource').textContent = eleSource === 'dem' ? 'Độ cao: DEM Copernicus 90 m' : 'Độ cao: từ file GPX';
  if (!analysis.hasElevation) {
    status('File GPX không có dữ liệu độ cao. Bấm “Lấy độ cao từ DEM” trong phần Thiết lập để bổ sung.', true);
  } else if (!analysis.climbs.length) {
    status('Không tìm thấy đoạn dốc nào với thiết lập hiện tại. Thử giảm “Leo tối thiểu” hoặc “Dốc TB tối thiểu”.');
  }

  store.set({ analysis, segs });
  select(analysis.climbs.find(c => c.rank === 1) || segs[0] || null);
}

store.on('segs', (segs, { analysis }) => {
  renderSummary(analysis);
  renderLegend();
  table.render(segs, null);
  chart.setData(analysis, segs);
  map.setData(analysis, segs);
  if (strategy) safe('strategy', () => strategy.setAnalysis(analysis, store.get().gpx && store.get().gpx.points));
  $('segSelect').innerHTML =
    segs.map((s, i) => `<option value="${i}">${esc(segmentLine(s))}</option>`).join('') +
    '<option value="custom">Đoạn tự chọn…</option>';
});

store.on('selected', (seg, { analysis, segs }) => {
  chart.setSelected(seg);
  if (!seg) return;
  table.highlight(seg);
  map.highlight(seg);
  $('customFrom').value = seg.startKm.toFixed(2);
  $('customTo').value = seg.endKm.toFixed(2);
  const i = segs.indexOf(seg);
  $('segSelect').value = i >= 0 ? String(i) : 'custom';
  if (poster) safe('poster', () => poster.show(analysis, seg));
});

// -------------------------------------------------------------------- loading
function loadText(text, fileName) {
  try {
    const gpx = parseGPX(text);
    if (!gpx.name) gpx.name = (fileName || 'GPX').replace(/\.gpx$/i, '');
    store.set({ gpx, origPoints: gpx.points, eleSource: 'gpx' });
    run();
    $('dropZone').classList.add('compact');
  } catch (err) {
    console.error(err);
    status('Không đọc được file: ' + err.message, true);
  }
}

const readFile = (file) => file && file.text().then(t => loadText(t, file.name));

async function loadSample() {
  try {
    const res = await fetch(SAMPLE_URL);
    if (!res.ok) throw new Error(res.status);
    loadText(await res.text(), SAMPLE_URL.split('/').pop());
  } catch (err) {
    status('Không tải được file mẫu (' + err.message + '). Hãy chạy qua web server: npm start', true);
  }
}

const DEM_LIMIT_MSG = {
  minute: 'Open-Meteo đang giới hạn 600 điểm/phút và vẫn bận sau khi chờ. Hãy thử lại sau 1–2 phút.',
  hour: 'Đã dùng hết hạn mức miễn phí của Open-Meteo trong giờ này (5.000 điểm/giờ cho mỗi địa chỉ IP). Hãy thử lại sau.',
  day: 'Đã dùng hết hạn mức miễn phí của Open-Meteo hôm nay (10.000 điểm/ngày cho mỗi địa chỉ IP). Hãy thử lại vào ngày mai, hoặc dùng độ cao có sẵn trong file GPX.',
};

async function useDem() {
  const btn = $('demBtn');
  btn.disabled = true;
  try {
    const { points, spacingM, calls, cached } = await fetchDemElevation(store.get().origPoints, {
      onProgress: p => { btn.textContent = `Đang tải DEM… ${Math.round(p * 100)}%`; },
      onWait: s => { btn.textContent = s > 0 ? `Chờ giới hạn Open-Meteo… ${s} s` : 'Đang tải DEM…'; },
    });
    store.set({ gpx: { ...store.get().gpx, points }, eleSource: 'dem' });
    run();
    $('eleSource').textContent = `Độ cao: DEM Copernicus 90 m · ${points.length} điểm, cách ${Math.round(spacingM)} m · ` +
      (cached ? 'lấy từ bộ nhớ đệm (0 lượt gọi API)' : `${calls} lượt gọi API`);
  } catch (err) {
    status('Không lấy được độ cao DEM: ' +
      (err instanceof DemRateLimitError ? DEM_LIMIT_MSG[err.scope] : err.message), true);
  } finally {
    btn.disabled = false;
    btn.textContent = DEM_LABEL;
  }
}

function useCustomRange() {
  const { analysis } = store.get();
  if (!analysis) return;
  const from = +$('customFrom').value, to = +$('customTo').value;
  if (!(to > from)) { status('“Đến km” phải lớn hơn “Từ km”.', true); return; }
  const seg = segmentForRange(analysis.profile, from, to);
  if (!seg) { status('Đoạn quá ngắn.', true); return; }
  status('');
  select(seg);
}

// --------------------------------------------------------------------- events
$('fileInput').addEventListener('change', e => readFile(e.target.files[0]));
$('demoBtn').addEventListener('click', loadSample);
$('reanalyzeBtn').addEventListener('click', run);
$('optDescents').addEventListener('change', run);
$('demBtn').addEventListener('click', useDem);
$('sortBy').addEventListener('change', e => table.setSort(e.target.value));
$('csvBtn').addEventListener('click', () =>
  downloadBlob(new Blob([table.toCsv()], { type: 'text/csv' }), fileStem(store.get().analysis.name) + '_segments.csv'));
$('segSelect').addEventListener('change', e =>
  (e.target.value === 'custom' ? useCustomRange() : select(store.get().segs[+e.target.value])));
$('customBtn').addEventListener('click', useCustomRange);

// drag & drop: .gpx → analyse, image → poster background
const dz = $('dropZone');
['dragenter', 'dragover'].forEach(t => document.addEventListener(t, e => { e.preventDefault(); dz.classList.add('over'); }));
document.addEventListener('dragleave', e => { e.preventDefault(); if (e.target === dz) dz.classList.remove('over'); });
document.addEventListener('drop', e => {
  e.preventDefault();
  dz.classList.remove('over');
  const f = e.dataTransfer.files[0];
  if (!f) return;
  if (/\.gpx$/i.test(f.name)) readFile(f);
  else if (f.type.startsWith('image/') && poster) poster.setBackground(f);
});

// ?sample (or ?demo) auto-loads the sample course
if (/[?&](sample|demo)\b/.test(location.search)) loadSample();

// ------------------------------------------------------- optional page parts
// (after the core handlers above, and guarded, so they can never block GPX loading)
safe('poster toggle', () => {
  const panel = document.getElementById('posterPanel');
  if (!panel) return;
  try { panel.open = localStorage.getItem('gca.poster.open') === '1'; } catch { /* storage unavailable */ }
  panel.addEventListener('toggle', () => {
    try { localStorage.setItem('gca.poster.open', panel.open ? '1' : '0'); } catch { /* ignore */ }
  });
});
safe('science', () => {
  renderScience(document.documentElement.lang === 'en' ? 'en' : 'vi');
  const link = document.getElementById('scienceLink');
  if (link) link.addEventListener('click', () => {
    document.querySelectorAll('#science details').forEach((d, k) => { if (k < 3) d.open = true; });
  });
});
window.__gcaReady = true;
