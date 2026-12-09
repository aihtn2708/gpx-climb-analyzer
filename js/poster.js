/*
 * GPX Climb Analyzer — poster renderer (Canvas 2D)
 * renderPoster(canvas, analysis, segment, options)
 */
(function (root) {
  'use strict';
  const GCA = root.GCA;

  const FONT = '"Barlow Condensed", "Roboto Condensed", "Arial Narrow", sans-serif';

  const LABELS = {
    vi: {
      len: 'ĐỘ DÀI', up: 'LEO LÊN', down: 'ĐỔ XUỐNG', avg: 'DỐC TB',
      max: (w) => `${w} M “GẮT” NHẤT`,
      titleTop: (name) => `ĐOẠN “GẮT” NHẤT CỰ LY ${name}`,
      titleN: (n, name) => `CON DỐC #${n} · ${name}`,
      titleDown: (n, name) => `ĐOẠN ĐỔ DỐC #${n} · ${name}`,
      subWp: (d, wp, verb, gain, len) =>
        `${d < 0.15 ? 'Ngay' : d < 1 ? 'Gần 1 km' : `Khoảng ${d.toFixed(1)} km`} sau khi rời khỏi ${wp}, cung đường ${verb} ${gain} m chỉ trong ${len} km.`,
      subKm: (km, verb, gain, len) => `Từ km ${km}, cung đường ${verb} ${gain} m chỉ trong ${len} km.`,
      verbUp: 'đi lên', verbDown: 'đổ xuống',
    },
    en: {
      len: 'LENGTH', up: 'ELEVATION GAIN', down: 'ELEVATION LOSS', avg: 'AVG GRADE',
      max: (w) => `STEEPEST ${w} M`,
      titleTop: (name) => `THE TOUGHEST SECTION · ${name}`,
      titleN: (n, name) => `CLIMB #${n} · ${name}`,
      titleDown: (n, name) => `DESCENT #${n} · ${name}`,
      subWp: (d, wp, verb, gain, len) =>
        `${d < 0.15 ? 'Right' : `${d.toFixed(1)} km`} after leaving ${wp}, the trail ${verb} ${gain} m in just ${len} km.`,
      subKm: (km, verb, gain, len) => `From km ${km}, the trail ${verb} ${gain} m in just ${len} km.`,
      verbUp: 'climbs', verbDown: 'drops',
    },
  };

  /** Default editable texts for a segment. */
  function defaultTexts(analysis, seg, lang) {
    const L = LABELS[lang] || LABELS.vi;
    const name = (analysis.name || 'GPX').toUpperCase();
    const isDown = seg.type === 'descent';
    let title;
    if (isDown) title = L.titleDown(seg.rank || 1, name);
    else if (seg.rank === 1) title = L.titleTop(name);
    else title = seg.rank ? L.titleN(seg.rank, name) : name;

    const a = Math.floor(seg.startKm), b = Math.ceil(seg.endKm);
    const heading = `KM ${a} - ${b === a ? a + 1 : b}`;

    const gain = Math.round(seg.gainAbs);
    const len = seg.lengthKm.toFixed(2);
    const verb = isDown ? L.verbDown : L.verbUp;
    const wps = (analysis.waypoints || []).filter(w => w.km <= seg.startKm + 0.05 && w.km > 0.05);
    const wp = wps[wps.length - 1];
    const subtitle = wp
      ? L.subWp(seg.startKm - wp.km, wp.name, verb, gain, len)
      : L.subKm(seg.startKm.toFixed(2), verb, gain, len);
    return { title, heading, subtitle };
  }

  let grainTile = null;
  function grain(ctx) {
    if (!grainTile) {
      grainTile = document.createElement('canvas');
      grainTile.width = grainTile.height = 256;
      const g = grainTile.getContext('2d');
      const img = g.createImageData(256, 256);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() * 255;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 22;
      }
      g.putImageData(img, 0, 0);
    }
    return ctx.createPattern(grainTile, 'repeat');
  }

  function setSpacing(ctx, px) { if ('letterSpacing' in ctx) ctx.letterSpacing = px + 'px'; }

  function fitFont(ctx, text, weight, size, maxW) {
    let s = size;
    ctx.font = `${weight} ${s}px ${FONT}`;
    while (ctx.measureText(text).width > maxW && s > 8) { s -= 1; ctx.font = `${weight} ${s}px ${FONT}`; }
    return s;
  }

  function wrap(ctx, text, maxW) {
    const words = text.split(/\s+/);
    const lines = [];
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawStat(ctx, x, y, u, value, unit, label, accent) {
    setSpacing(ctx, 0);
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${62 * u}px ${FONT}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(value, x, y);
    const w = ctx.measureText(value).width;
    ctx.font = `600 ${20 * u}px ${FONT}`;
    ctx.fillText(unit, x + w + 6 * u, y);
    ctx.fillStyle = accent;
    setSpacing(ctx, 1.6 * u);
    ctx.font = `600 ${21 * u}px ${FONT}`;
    ctx.fillText(label, x, y + 44 * u);
    setSpacing(ctx, 0);
  }

  function drawMiniMap(ctx, prof, seg, box, accent, u) {
    const n = prof.lat.length;
    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for (let i = 0; i < n; i++) {
      if (prof.lat[i] < minLat) minLat = prof.lat[i];
      if (prof.lat[i] > maxLat) maxLat = prof.lat[i];
      if (prof.lon[i] < minLon) minLon = prof.lon[i];
      if (prof.lon[i] > maxLon) maxLon = prof.lon[i];
    }
    const k = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
    const wDeg = (maxLon - minLon) * k || 1e-6, hDeg = (maxLat - minLat) || 1e-6;
    const sc = Math.min(box.w / wDeg, box.h / hDeg);
    const ox = box.x + (box.w - wDeg * sc) / 2, oy = box.y + (box.h - hDeg * sc) / 2;
    const X = i => ox + (prof.lon[i] - minLon) * k * sc;
    const Y = i => oy + (maxLat - prof.lat[i]) * sc;
    const stride = Math.max(1, Math.floor(n / 1500));
    ctx.save();
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 1.6 * u;
    ctx.beginPath();
    for (let i = 0; i < n; i += stride) i === 0 ? ctx.moveTo(X(i), Y(i)) : ctx.lineTo(X(i), Y(i));
    ctx.lineTo(X(n - 1), Y(n - 1));
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4 * u;
    ctx.beginPath();
    for (let i = seg.i0; i <= seg.i1; i++) i === seg.i0 ? ctx.moveTo(X(i), Y(i)) : ctx.lineTo(X(i), Y(i));
    ctx.stroke();
    ctx.restore();
  }

  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} analysis  result of GCA.analyze
   * @param {object} seg       a climb/descent (or custom) from GCA.segmentStats
   * @param {object} o         { width, height, bg (Image|null), dim, title, heading, subtitle,
   *                             lang, accent, windowM, showMap, classes }
   */
  function renderPoster(canvas, analysis, seg, o) {
    o = Object.assign({ width: 1620, height: 1620, dim: 0.45, lang: 'vi', accent: '#d7f23a', windowM: 'auto', showMap: true, grain: true }, o || {});
    const L = LABELS[o.lang] || LABELS.vi;
    const W = o.width, H = o.height;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const u = W / 1000;
    const prof = analysis.profile, e = prof.eleSmooth;
    const sign = seg.type === 'descent' ? -1 : 1;
    const accent = o.accent;
    const classes = o.classes || GCA.DEFAULT_CLASSES;

    // ---------- background
    ctx.fillStyle = '#0c0f0d';
    ctx.fillRect(0, 0, W, H);
    if (o.bg) {
      const iw = o.bg.naturalWidth || o.bg.width, ih = o.bg.naturalHeight || o.bg.height;
      const s = Math.max(W / iw, H / ih);
      ctx.drawImage(o.bg, (W - iw * s) / 2, (H - ih * s) / 2, iw * s, ih * s);
      ctx.fillStyle = `rgba(0,0,0,${o.dim})`;
      ctx.fillRect(0, 0, W, H);
    } else {
      const rg = ctx.createRadialGradient(W * 0.7, H * 0.25, 0, W * 0.7, H * 0.25, W * 0.9);
      rg.addColorStop(0, '#2a3a2c');
      rg.addColorStop(1, '#0a0c0b');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
    }
    const vg = ctx.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, 'rgba(0,0,0,0.35)');
    vg.addColorStop(0.35, 'rgba(0,0,0,0.05)');
    vg.addColorStop(0.6, 'rgba(0,0,0,0.25)');
    vg.addColorStop(1, 'rgba(0,0,0,0.9)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    if (o.grain) { ctx.fillStyle = grain(ctx); ctx.fillRect(0, 0, W, H); }

    // ---------- frame lines
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = Math.max(1, 1.2 * u);
    const fx0 = 46 * u, fx1 = W - 46 * u, fy0 = 56 * u, fy1 = H - 44 * u;
    ctx.beginPath();
    ctx.moveTo(fx0, 0); ctx.lineTo(fx0, H);
    ctx.moveTo(fx1, 0); ctx.lineTo(fx1, H);
    ctx.moveTo(0, fy0); ctx.lineTo(W, fy0);
    ctx.moveTo(0, fy1); ctx.lineTo(W, fy1);
    ctx.stroke();

    // vertical offset for tall formats
    const top = Math.max(0, (H - W) * 0.25);
    const X0 = 75 * u, X1 = 925 * u;

    // ---------- title block
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = accent;
    setSpacing(ctx, 2.2 * u);
    fitFont(ctx, o.title || '', 600, 24 * u, X1 - X0);
    ctx.fillText(o.title || '', X0, top + 118 * u);

    setSpacing(ctx, 0);
    ctx.fillStyle = '#fff';
    fitFont(ctx, o.heading || '', 700, 92 * u, X1 - X0);
    ctx.fillText(o.heading || '', X0, top + 202 * u);

    ctx.font = `600 ${22 * u}px ${FONT}`;
    const subW = o.showMap ? 560 * u : X1 - X0;
    const lines = wrap(ctx, o.subtitle || '', subW).slice(0, 3);
    lines.forEach((ln, k) => ctx.fillText(ln, X0, top + 246 * u + k * 32 * u));

    // ---------- stats
    const wAuto = seg.lengthKm >= 1.5 ? 1000 : seg.lengthKm >= 0.7 ? 500 : 100;
    const winM = o.windowM === 'auto' ? wAuto : +o.windowM;
    const statsY = top + 362 * u;
    const m100 = seg.max100 || GCA.steepestWindow(prof, e, seg.i0, seg.i1, Math.min(100, (seg.i1 - seg.i0) * prof.step), sign);
    drawStat(ctx, X0, statsY, u, seg.lengthKm.toFixed(2), 'KM', L.len, accent);
    drawStat(ctx, X0 + 213 * u, statsY, u, String(Math.round(seg.gainAbs)), 'M', sign > 0 ? L.up : L.down, accent);
    drawStat(ctx, X0 + 425 * u, statsY, u, String(Math.round(Math.abs(seg.avgGrade))), '%', L.avg, accent);
    drawStat(ctx, X0 + 638 * u, statsY, u, m100 ? String(Math.round(Math.abs(m100.grade))) : '–', '%', L.max(100), accent);

    if (o.showMap) drawMiniMap(ctx, prof, seg, { x: 745 * u, y: top + 232 * u, w: 180 * u, h: 110 * u }, accent, u);

    // ---------- profile
    const lenM = (seg.i1 - seg.i0) * prof.step;
    const padN = Math.round(Math.max(60, 0.035 * lenM) / prof.step);
    const p0 = Math.max(0, seg.i0 - padN), p1 = Math.min(e.length - 1, seg.i1 + padN);
    const baseY = H - 112 * u;
    const plotTop = top + 560 * u;
    let eMin = Infinity, eMax = -Infinity;
    for (let i = p0; i <= p1; i++) { if (e[i] < eMin) eMin = e[i]; if (e[i] > eMax) eMax = e[i]; }
    const range = Math.max(eMax - eMin, 20);
    const plotH = baseY - plotTop;
    const minBar = 0.055 * plotH;
    const xOf = i => X0 + (i - p0) / (p1 - p0) * (X1 - X0);
    const yOf = v => baseY - minBar - (v - eMin) / range * (plotH - minBar);

    // decorative dashed lead-in lines (from the left edge to the profile start)
    ctx.save();
    ctx.setLineDash([10 * u, 8 * u]);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2 * u;
    ctx.beginPath();
    ctx.moveTo(0, yOf(e[p0]) - 0.3 * plotH); ctx.lineTo(X0, yOf(e[p0]));
    ctx.moveTo(0, baseY + 16 * u); ctx.lineTo(X0, baseY);
    ctx.stroke();
    ctx.restore();

    // grade bars
    const binM = Math.max(prof.step * 2, Math.round(((p1 - p0) * prof.step) / 46 / prof.step) * prof.step);
    const bins = GCA.gradeBins(prof, e, p0, p1, binM, classes);
    for (const bn of bins) {
      const g = sign * bn.grade;
      ctx.fillStyle = g < 0 ? classes[0].color : classes[bn.cls].color;
      ctx.beginPath();
      ctx.moveTo(xOf(bn.i0), baseY);
      for (let i = bn.i0; i <= bn.i1; i++) ctx.lineTo(xOf(i), yOf(e[i]));
      ctx.lineTo(xOf(bn.i1), baseY);
      ctx.closePath();
      ctx.fill();
    }
    // thin seams between bars
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    for (const bn of bins) { ctx.beginPath(); ctx.moveTo(xOf(bn.i0), baseY); ctx.lineTo(xOf(bn.i0), yOf(e[bn.i0])); ctx.stroke(); }

    // white profile line (slightly rough, like a torn paper edge)
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 6 * u;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3.2 * u;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
    for (let i = p0; i <= p1; i++) {
      const y = yOf(e[i]) + rnd() * 1.6 * u;
      i === p0 ? ctx.moveTo(xOf(i), y) : ctx.lineTo(xOf(i), y);
    }
    ctx.stroke();
    ctx.restore();

    // steepest window bracket
    const win = GCA.steepestWindow(prof, e, seg.i0, seg.i1, Math.min(winM, lenM), sign);
    ctx.font = `600 ${26 * u}px ${FONT}`;
    ctx.textBaseline = 'alphabetic';
    let by = null;
    if (win) {
      const bx0 = xOf(win.i0), bx1 = xOf(win.i1);
      let peakY = Infinity;
      for (let i = win.i0; i <= win.i1; i++) peakY = Math.min(peakY, yOf(e[i]));
      by = Math.max(top + 470 * u, peakY - 82 * u);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.6 * u;
      ctx.beginPath();
      ctx.moveTo(bx0, by + 14 * u); ctx.lineTo(bx0, by); ctx.lineTo(bx1, by); ctx.lineTo(bx1, by + 14 * u);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.textAlign = 'center';
      setSpacing(ctx, 1.5 * u);
      const wl = win.lengthM >= 1000 ? `${(win.lengthM / 1000).toFixed(win.lengthM % 1000 ? 1 : 0)} KM` : `${Math.round(win.lengthM)} M`;
      ctx.fillText(`${wl} · ${Math.round(Math.abs(win.grade))}%`, (bx0 + bx1) / 2, by - 14 * u);
      setSpacing(ctx, 0);
    }

    // elevation labels at segment start / end
    ctx.fillStyle = '#fff';
    setSpacing(ctx, 1.2 * u);
    ctx.font = `600 ${24 * u}px ${FONT}`;
    const xs = xOf(seg.i0), xe = xOf(seg.i1);
    const lowI = sign > 0 ? seg.i0 : seg.i1, highI = sign > 0 ? seg.i1 : seg.i0;
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(e[lowI])} M`, Math.max(X0 + 60 * u, xOf(lowI) + 70 * u), yOf(e[lowI]) - 56 * u);
    ctx.textAlign = 'right';
    const hx = Math.min(X1, xOf(highI));
    const hy = by !== null && Math.abs(xOf(highI) - xOf(win.i1)) < 40 * u ? by + 46 * u : yOf(e[highI]) - 28 * u;
    ctx.fillText(`${Math.round(e[highI])} M`, hx - 6 * u, hy);

    // km labels
    ctx.font = `600 ${25 * u}px ${FONT}`;
    const ky = baseY + 44 * u;
    ctx.textAlign = 'center';
    ctx.fillText(seg.startKm.toFixed(2), xs, ky);
    ctx.fillText(`${seg.endKm.toFixed(2)} KM`, Math.min(xe, X1 - 50 * u), ky);
    if (win) {
      const xm = xOf(win.i0);
      if (xm - xs > 120 * u && xe - xm > 150 * u) ctx.fillText(win.startKm.toFixed(2), xm, ky);
    }
    setSpacing(ctx, 0);
    ctx.textAlign = 'left';
    return canvas;
  }

  root.GCAPoster = { renderPoster, defaultTexts, LABELS };
})(typeof self !== 'undefined' ? self : this);
