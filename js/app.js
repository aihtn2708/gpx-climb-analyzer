/* GPX Climb Analyzer — UI */
(function () {
  'use strict';
  const GCA = window.GCA, Poster = window.GCAPoster;
  const $ = (id) => document.getElementById(id);

  const state = {
    gpx: null,          // parsed GPX (points may be replaced by DEM)
    origPoints: null,
    eleSource: 'gpx',
    res: null,          // analysis result
    segs: [],           // climbs (+descents)
    sel: null,          // selected segment
    bg: null,           // background Image
    textsDirty: false,
    map: null, mapLayers: [], hoverMarker: null,
  };

  // ------------------------------------------------------------ helpers
  const fmt = (v, d = 0) => (v === null || v === undefined || !isFinite(v)) ? '–' : Number(v).toFixed(d);
  function status(msg, isErr) {
    const el = $('status');
    if (!msg) { el.hidden = true; return; }
    el.hidden = false; el.textContent = msg; el.classList.toggle('error', !!isErr);
  }
  function classColor(grade) { return GCA.DEFAULT_CLASSES[GCA.gradeClass(grade)].color; }
  function readOpts() {
    return {
      step: Math.max(2, +$('optStep').value || 10),
      smoothM: Math.max(0, +$('optSmooth').value || 0),
      tol: Math.max(1, +$('optTol').value || 10),
      minGain: Math.max(1, +$('optMinGain').value || 50),
      minGrade: Math.max(0, +$('optMinGrade').value || 0),
    };
  }

  // ------------------------------------------------------------- loading
  function loadText(text, fileName) {
    try {
      const gpx = GCA.parseGPX(text);
      if (!gpx.name) gpx.name = (fileName || 'GPX').replace(/\.gpx$/i, '');
      state.gpx = gpx;
      state.origPoints = gpx.points;
      state.eleSource = 'gpx';
      state.textsDirty = false;
      run();
      $('dropZone').classList.add('compact');
    } catch (err) {
      console.error(err);
      status('Không đọc được file: ' + err.message, true);
    }
  }

  function run() {
    status('');
    const res = GCA.analyze(state.gpx, readOpts());
    state.res = res;
    const withDesc = $('optDescents').checked;
    state.segs = res.climbs.concat(withDesc ? res.descents : []);
    $('results').hidden = false;
    $('eleSource').textContent = state.eleSource === 'dem' ? 'Độ cao: DEM Copernicus 90 m' : 'Độ cao: từ file GPX';
    if (!res.hasElevation) status('File GPX không có dữ liệu độ cao. Bấm “Lấy độ cao từ DEM” trong phần Thiết lập để bổ sung.', true);
    else if (!res.climbs.length) status('Không tìm thấy đoạn dốc nào với thiết lập hiện tại. Thử giảm “Leo tối thiểu” hoặc “Dốc TB tối thiểu”.');

    const best = res.climbs.find(c => c.rank === 1) || state.segs[0] || null;
    renderSummary();
    renderLegend();
    renderTable();
    renderSegSelect();
    renderMap();
    select(best, true);
  }

  // ------------------------------------------------------------ summary
  function renderSummary() {
    const r = state.res;
    const top = r.climbs.find(c => c.rank === 1);
    const cards = [
      ['title', r.name || '—', 'Tên cung đường'],
      ['', fmt(r.totalKm, 2) + '<small>km</small>', 'Cự ly'],
      ['', '+' + fmt(r.ascent) + '<small>m</small>', 'Tổng leo'],
      ['', '−' + fmt(r.descent) + '<small>m</small>', 'Tổng đổ'],
      ['', fmt(r.minEle) + '–' + fmt(r.maxEle) + '<small>m</small>', 'Độ cao thấp–cao'],
      ['', String(r.climbs.length), 'Số đoạn dốc'],
      ['', top ? `${fmt(top.startKm, 1)}–${fmt(top.endKm, 1)}<small>km</small>` : '–', 'Đoạn gắt nhất'],
    ];
    $('summary').innerHTML = cards.map(([c, v, k]) => `<div class="card ${c}"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('');
  }

  function renderLegend() {
    $('legend').innerHTML = GCA.DEFAULT_CLASSES.map(c => `<span><i style="background:${c.color}"></i>${c.label}</span>`).join('');
  }

  // -------------------------------------------------------------- table
  function sortedSegs() {
    const k = $('sortBy').value;
    const val = {
      fiets: s => s.fiets,
      avg: s => Math.abs(s.avgGrade),
      max1k: s => s.max1k ? Math.abs(s.max1k.grade) : -1,
      max100: s => s.max100 ? Math.abs(s.max100.grade) : -1,
      gain: s => s.gainAbs,
      start: s => -s.startKm,
    }[k];
    return state.segs.slice().sort((a, b) => val(b) - val(a));
  }

  function renderTable() {
    const rows = sortedSegs();
    const head = `<thead><tr><th>#</th><th>Loại</th><th>Km</th><th>Dài (km)</th><th>Độ cao (m)</th><th>Chênh (m)</th><th>Dốc TB</th><th>Max 100 m</th><th>Max 1 km</th><th>FIETS</th><th>Hạng</th></tr></thead>`;
    const body = rows.map((s) => {
      const idx = state.segs.indexOf(s);
      const isC = s.type === 'climb';
      return `<tr data-i="${idx}" class="${s === state.sel ? 'sel' : ''}">
        <td>${s.rank}</td>
        <td><span class="tag ${s.type}">${isC ? 'LEO' : 'ĐỔ'}</span></td>
        <td>${fmt(s.startKm, 2)} → ${fmt(s.endKm, 2)}</td>
        <td>${fmt(s.lengthKm, 2)}</td>
        <td>${fmt(s.startEle)} → ${fmt(s.endEle)}</td>
        <td>${isC ? '+' : '−'}${fmt(s.gainAbs)}</td>
        <td><span class="gbar" style="background:${classColor(s.avgGrade)}"></span>${fmt(Math.abs(s.avgGrade), 1)}%</td>
        <td>${s.max100 ? fmt(Math.abs(s.max100.grade), 0) + '%' : '–'}</td>
        <td>${s.max1k ? fmt(Math.abs(s.max1k.grade), 1) + '%' : '–'}</td>
        <td>${fmt(s.fiets, 2)}</td>
        <td>${isC ? s.category : ''}</td>
      </tr>`;
    }).join('');
    $('segTable').innerHTML = head + '<tbody>' + (body || '<tr><td colspan="11" style="text-align:center;color:var(--muted)">Không có đoạn nào</td></tr>') + '</tbody>';
    $('segTable').querySelectorAll('tbody tr[data-i]').forEach(tr => {
      tr.addEventListener('click', () => select(state.segs[+tr.dataset.i]));
    });
  }

  function renderSegSelect() {
    const sel = $('segSelect');
    sel.innerHTML = state.segs.map((s, i) =>
      `<option value="${i}">${s.type === 'climb' ? 'Leo' : 'Đổ'} #${s.rank} · km ${fmt(s.startKm, 2)}–${fmt(s.endKm, 2)} · ${fmt(s.gainAbs)} m · ${fmt(Math.abs(s.avgGrade), 1)}%</option>`
    ).join('') + '<option value="custom">Đoạn tự chọn…</option>';
  }

  // ----------------------------------------------------------- selection
  function select(seg, fromRun) {
    state.sel = seg;
    if (!seg) { drawProfile(); return; }
    $('customFrom').value = seg.startKm.toFixed(2);
    $('customTo').value = seg.endKm.toFixed(2);
    const i = state.segs.indexOf(seg);
    $('segSelect').value = i >= 0 ? String(i) : 'custom';
    document.querySelectorAll('#segTable tbody tr').forEach(tr => tr.classList.toggle('sel', +tr.dataset.i === i));
    fillTexts(); // new segment → regenerate default texts
    drawProfile();
    highlightMap();
    drawPoster();
  }

  function fillTexts() {
    if (!state.sel) return;
    const t = Poster.defaultTexts(state.res, state.sel, $('lang').value);
    $('txtTitle').value = t.title;
    $('txtHeading').value = t.heading;
    $('txtSubtitle').value = t.subtitle;
    state.textsDirty = false;
  }

  function customSegment() {
    const r = state.res; if (!r) return;
    const prof = r.profile, e = prof.eleSmooth;
    let a = +$('customFrom').value, b = +$('customTo').value;
    if (!(b > a)) { status('“Đến km” phải lớn hơn “Từ km”.', true); return; }
    const i0 = Math.max(0, Math.round(a * 1000 / prof.step));
    const i1 = Math.min(e.length - 1, Math.round(b * 1000 / prof.step));
    if (i1 - i0 < 3) { status('Đoạn quá ngắn.', true); return; }
    const s = GCA.segmentStats(prof, e, i0, i1);
    s.type = s.net >= 0 ? 'climb' : 'descent';
    s.rank = null;
    status('');
    select(s);
  }

  // -------------------------------------------------------------- profile chart
  let profGeom = null;
  function drawProfile() {
    const r = state.res; if (!r) return;
    const cv = $('profileCanvas');
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const prof = r.profile, e = prof.eleSmooth, n = e.length;
    const pad = { l: 44, r: 10, t: 16, b: 26 };
    const eMin = r.minEle, eMax = r.maxEle, range = Math.max(10, eMax - eMin);
    const lo = eMin - range * 0.08, hi = eMax + range * 0.08;
    const x = i => pad.l + (i / (n - 1)) * (W - pad.l - pad.r);
    const y = v => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    profGeom = { x, y, pad, W, H, n };

    // grid
    ctx.strokeStyle = '#2a312c'; ctx.fillStyle = '#8f9a92'; ctx.font = '11px system-ui'; ctx.lineWidth = 1;
    const eStep = niceStep((hi - lo) / 4);
    for (let v = Math.ceil(lo / eStep) * eStep; v <= hi; v += eStep) {
      ctx.beginPath(); ctx.moveTo(pad.l, y(v)); ctx.lineTo(W - pad.r, y(v)); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(Math.round(v), pad.l - 6, y(v) + 4);
    }
    const kStep = niceStep(r.totalKm / 8);
    ctx.textAlign = 'center';
    for (let k = 0; k <= r.totalKm + 1e-9; k += kStep) {
      const i = Math.min(n - 1, Math.round(k * 1000 / prof.step));
      ctx.fillText(k.toFixed(kStep < 1 ? 1 : 0), x(i), H - 8);
    }

    // segment highlight bands
    for (const s of state.segs) {
      ctx.fillStyle = s === state.sel ? 'rgba(215,242,58,0.14)' : 'rgba(255,255,255,0.04)';
      ctx.fillRect(x(s.i0), pad.t, x(s.i1) - x(s.i0), H - pad.t - pad.b);
    }
    if (state.sel && state.segs.indexOf(state.sel) < 0) {
      ctx.fillStyle = 'rgba(215,242,58,0.14)';
      ctx.fillRect(x(state.sel.i0), pad.t, x(state.sel.i1) - x(state.sel.i0), H - pad.t - pad.b);
    }

    // grade-coloured area
    const binM = Math.max(prof.step, Math.round(r.totalKm * 1000 / 500 / prof.step) * prof.step);
    const bins = GCA.gradeBins(prof, e, 0, n - 1, binM);
    const base = y(lo);
    for (const b of bins) {
      ctx.fillStyle = b.grade < 0 ? 'rgba(90,100,95,0.55)' : GCA.DEFAULT_CLASSES[b.cls].color;
      ctx.beginPath(); ctx.moveTo(x(b.i0), base);
      for (let i = b.i0; i <= b.i1; i++) ctx.lineTo(x(i), y(e[i]));
      ctx.lineTo(x(b.i1), base); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < n; i++) i ? ctx.lineTo(x(i), y(e[i])) : ctx.moveTo(x(i), y(e[i]));
    ctx.stroke();

    // rank labels
    ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
    for (const s of state.segs) {
      if (s.type !== 'climb') continue;
      const xm = (x(s.i0) + x(s.i1)) / 2;
      const ym = y(Math.max(s.startEle, s.endEle)) - 8;
      ctx.fillStyle = s === state.sel ? '#d7f23a' : '#e9ece8';
      ctx.fillText('#' + s.rank, xm, Math.max(12, ym));
    }
    // waypoints
    ctx.fillStyle = '#8ac4ff'; ctx.font = '10px system-ui';
    for (const w of r.waypoints) {
      const i = Math.round(w.km * 1000 / prof.step);
      ctx.fillRect(x(i) - 0.5, pad.t, 1, H - pad.t - pad.b);
      ctx.save(); ctx.translate(x(i) + 3, pad.t + 2); ctx.rotate(Math.PI / 2); ctx.textAlign = 'left'; ctx.fillText(w.name, 0, 0); ctx.restore();
    }
  }

  function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / p;
    return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
  }

  function profileIndexAt(evt) {
    if (!profGeom) return -1;
    const rect = $('profileCanvas').getBoundingClientRect();
    const px = evt.clientX - rect.left;
    const { pad, W, n } = profGeom;
    const t = (px - pad.l) / (W - pad.l - pad.r);
    if (t < 0 || t > 1) return -1;
    return Math.round(t * (n - 1));
  }

  function onProfileMove(evt) {
    const i = profileIndexAt(evt);
    const tip = $('profileTip');
    if (i < 0) { tip.hidden = true; return; }
    const prof = state.res.profile, e = prof.eleSmooth;
    const w = Math.max(1, Math.round(50 / prof.step));
    const a = Math.max(0, i - w), b = Math.min(e.length - 1, i + w);
    const g = (e[b] - e[a]) / (prof.dist[b] - prof.dist[a]) * 100;
    tip.hidden = false;
    tip.style.left = profGeom.x(i) + 'px';
    tip.style.top = profGeom.y(e[i]) + 'px';
    tip.textContent = `km ${(prof.dist[i] / 1000).toFixed(2)} · ${Math.round(e[i])} m · ${g.toFixed(1)}%`;
    if (state.hoverMarker) { state.hoverMarker.setLatLng([prof.lat[i], prof.lon[i]]); state.hoverMarker.setStyle({ opacity: 1, fillOpacity: 1 }); }
  }

  function onProfileClick(evt) {
    const i = profileIndexAt(evt);
    if (i < 0) return;
    const hit = state.segs.find(s => i >= s.i0 && i <= s.i1);
    if (hit) select(hit);
  }

  // ---------------------------------------------------------------- map
  function renderMap() {
    if (typeof L === 'undefined') { document.querySelector('.map-panel').style.display = 'none'; return; }
    const prof = state.res.profile;
    if (!state.map) {
      state.map = L.map('map', { zoomControl: true, attributionControl: true });
      const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });
      const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenStreetMap, SRTM | © OpenTopoMap (CC-BY-SA)' });
      topo.addTo(state.map);
      L.control.layers({ 'Địa hình (OpenTopoMap)': topo, 'OpenStreetMap': osm }).addTo(state.map);
    }
    state.mapLayers.forEach(l => l.remove());
    state.mapLayers = [];
    const stride = Math.max(1, Math.floor(prof.lat.length / 4000));
    const ll = [];
    for (let i = 0; i < prof.lat.length; i += stride) ll.push([prof.lat[i], prof.lon[i]]);
    const track = L.polyline(ll, { color: '#ffffff', weight: 6, opacity: 0.9 }).addTo(state.map);
    const track2 = L.polyline(ll, { color: '#222', weight: 2.5, opacity: 0.9 }).addTo(state.map);
    state.mapLayers.push(track, track2);
    for (const s of state.segs) {
      const pts = [];
      for (let i = s.i0; i <= s.i1; i += 2) pts.push([prof.lat[i], prof.lon[i]]);
      const line = L.polyline(pts, { color: s.type === 'climb' ? '#ff2a2a' : '#3a9bff', weight: 5, opacity: 0.85 })
        .bindTooltip(`${s.type === 'climb' ? 'Leo' : 'Đổ'} #${s.rank}: ${fmt(s.lengthKm, 2)} km · ${fmt(s.gainAbs)} m · ${fmt(Math.abs(s.avgGrade), 1)}%`)
        .on('click', () => select(s))
        .addTo(state.map);
      line._seg = s;
      state.mapLayers.push(line);
    }
    for (const w of state.res.waypoints) {
      const i = Math.round(w.km * 1000 / prof.step);
      state.mapLayers.push(L.circleMarker([prof.lat[i], prof.lon[i]], { radius: 5, color: '#8ac4ff', fillColor: '#12263b', fillOpacity: 1, weight: 2 })
        .bindTooltip(`${w.name} · km ${w.km.toFixed(2)}`).addTo(state.map));
    }
    state.hoverMarker = L.circleMarker([prof.lat[0], prof.lon[0]], { radius: 6, color: '#000', weight: 2, fillColor: '#d7f23a', fillOpacity: 0, opacity: 0 }).addTo(state.map);
    state.mapLayers.push(state.hoverMarker);
    state.selLayer = null;
    setTimeout(() => { state.map.invalidateSize(); state.map.fitBounds(track.getBounds(), { padding: [16, 16] }); }, 0);
  }

  function highlightMap() {
    if (!state.map || !state.sel) return;
    const prof = state.res.profile, s = state.sel;
    if (state.selLayer) state.selLayer.remove();
    const pts = [];
    for (let i = s.i0; i <= s.i1; i++) pts.push([prof.lat[i], prof.lon[i]]);
    state.selLayer = L.polyline(pts, { color: '#d7f23a', weight: 8, opacity: 1 }).addTo(state.map);
  }

  // -------------------------------------------------------------- poster
  let drawQueued = false;
  function drawPoster() {
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(async () => {
      drawQueued = false;
      if (!state.sel) return;
      try { await document.fonts.load('700 40px "Barlow Condensed"'); await document.fonts.load('600 40px "Barlow Condensed"'); } catch (_) { /* offline fallback */ }
      const [w, h] = $('size').value.split('x').map(Number);
      Poster.renderPoster($('posterCanvas'), state.res, state.sel, {
        width: w, height: h,
        bg: state.bg,
        dim: +$('dim').value,
        lang: $('lang').value,
        accent: $('accent').value,
        windowM: $('windowM').value,
        showMap: $('showMap').checked,
        title: $('txtTitle').value,
        heading: $('txtHeading').value,
        subtitle: $('txtSubtitle').value,
      });
    });
  }

  function downloadPNG() {
    const cv = $('posterCanvas');
    const s = state.sel;
    const name = `${(state.res.name || 'course').replace(/[^\w\-]+/g, '_')}_km${s.startKm.toFixed(1)}-${s.endKm.toFixed(1)}.png`;
    cv.toBlob(blob => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, 'image/png');
  }

  function downloadCSV() {
    const head = ['type', 'rank', 'start_km', 'end_km', 'length_km', 'start_ele_m', 'end_ele_m', 'elevation_change_m', 'avg_grade_pct', 'max100m_pct', 'max1km_pct', 'max1km_start_km', 'fiets', 'category'];
    const rows = sortedSegs().map(s => [s.type, s.rank, fmt(s.startKm, 3), fmt(s.endKm, 3), fmt(s.lengthKm, 3), fmt(s.startEle, 1), fmt(s.endEle, 1), fmt(s.net, 1), fmt(s.avgGrade, 2),
      s.max100 ? fmt(s.max100.grade, 2) : '', s.max1k ? fmt(s.max1k.grade, 2) : '', s.max1k ? fmt(s.max1k.startKm, 3) : '', fmt(s.fiets, 3), s.type === 'climb' ? s.category : '']);
    const csv = '﻿' + [head].concat(rows).map(r => r.join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = (state.res.name || 'course').replace(/[^\w\-]+/g, '_') + '_segments.csv';
    document.body.appendChild(a); a.click(); a.remove();
  }

  async function useDem() {
    const btn = $('demBtn');
    btn.disabled = true;
    try {
      const pts = await GCA.fetchDemElevation(state.origPoints, 50, p => { btn.textContent = `Đang tải DEM… ${Math.round(p * 100)}%`; });
      state.gpx = Object.assign({}, state.gpx, { points: pts });
      state.eleSource = 'dem';
      run();
    } catch (err) {
      status('Không lấy được độ cao DEM: ' + err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Lấy độ cao từ DEM (Open-Meteo)';
    }
  }

  // -------------------------------------------------------------- events
  function readFile(file) {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => loadText(fr.result, file.name);
    fr.readAsText(file);
  }
  $('fileInput').addEventListener('change', e => readFile(e.target.files[0]));
  $('demoBtn').addEventListener('click', () => loadText(window.SAMPLE_GPX, window.SAMPLE_FILE));
  const dz = $('dropZone');
  ['dragenter', 'dragover'].forEach(t => document.addEventListener(t, e => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => document.addEventListener(t, e => { e.preventDefault(); if (t === 'drop' || e.target === dz) dz.classList.remove('over'); }));
  document.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f && /\.gpx$/i.test(f.name)) readFile(f); else if (f && f.type.startsWith('image/')) loadBg(f); });

  $('reanalyzeBtn').addEventListener('click', run);
  $('optDescents').addEventListener('change', run);
  $('demBtn').addEventListener('click', useDem);
  $('sortBy').addEventListener('change', renderTable);
  $('csvBtn').addEventListener('click', downloadCSV);
  $('segSelect').addEventListener('change', e => { if (e.target.value === 'custom') customSegment(); else select(state.segs[+e.target.value]); });
  $('customBtn').addEventListener('click', customSegment);
  $('lang').addEventListener('change', () => { fillTexts(); drawPoster(); });
  $('resetTextBtn').addEventListener('click', () => { fillTexts(); drawPoster(); });
  ['txtTitle', 'txtHeading', 'txtSubtitle'].forEach(id => $(id).addEventListener('input', () => { state.textsDirty = true; drawPoster(); }));
  ['dim', 'size', 'windowM', 'accent', 'showMap'].forEach(id => $(id).addEventListener('input', drawPoster));
  $('downloadBtn').addEventListener('click', downloadPNG);
  function loadBg(file) {
    const img = new Image();
    img.onload = () => { state.bg = img; drawPoster(); };
    img.src = URL.createObjectURL(file);
  }
  $('bgInput').addEventListener('change', e => { if (e.target.files[0]) loadBg(e.target.files[0]); });
  const pc = $('profileCanvas');
  pc.addEventListener('mousemove', onProfileMove);
  pc.addEventListener('mouseleave', () => { $('profileTip').hidden = true; if (state.hoverMarker) state.hoverMarker.setStyle({ opacity: 0, fillOpacity: 0 }); });
  pc.addEventListener('click', onProfileClick);
  window.addEventListener('resize', () => drawProfile());

  // auto-load the sample course with ?sample (or ?demo)
  if (/[?&](sample|demo)\b/.test(location.search)) loadText(window.SAMPLE_GPX, window.SAMPLE_FILE);
})();
