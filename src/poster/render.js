/**
 * Climb poster renderer (Canvas 2D → PNG).
 * Layout is expressed in units of `u` = width / 1000 so every size scales.
 */
import { GRADE_CLASSES, gradeBins } from '../core/grades.js';
import { steepestWindow } from '../core/stats.js';
import { labelsFor, planLabelsFor } from './texts.js';
import { font, setSpacing, fitFont, wrap, prng, grainPattern } from './canvas.js';

export const POSTER_DEFAULTS = Object.freeze({
  width: 1620, height: 1620,
  bg: null,            // HTMLImageElement | null
  dim: 0.45,           // darkening over the photo
  lang: 'vi',
  accent: '#d7f23a',
  windowM: 'auto',     // steepest-window length: 'auto' | metres
  showMap: true,
  grain: true,
  classes: GRADE_CLASSES,
  title: '', heading: '', subtitle: '',
  plan: null,          // climbStrategy() result: adds the strategy row and clock ticks
  showPlan: true,
});

const autoWindow = (lengthKm) => (lengthKm >= 1.5 ? 1000 : lengthKm >= 0.7 ? 500 : 100);

// ------------------------------------------------------------------ layers
function drawBackground(ctx, W, H, o) {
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
  if (o.grain) { ctx.fillStyle = grainPattern(ctx); ctx.fillRect(0, 0, W, H); }
}

function drawFrame(ctx, W, H, u) {
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = Math.max(1, 1.2 * u);
  const fx0 = 46 * u, fx1 = W - 46 * u, fy0 = 56 * u, fy1 = H - 44 * u;
  ctx.beginPath();
  ctx.moveTo(fx0, 0); ctx.lineTo(fx0, H);
  ctx.moveTo(fx1, 0); ctx.lineTo(fx1, H);
  ctx.moveTo(0, fy0); ctx.lineTo(W, fy0);
  ctx.moveTo(0, fy1); ctx.lineTo(W, fy1);
  ctx.stroke();
}

function drawHeader(ctx, lay, o) {
  const { u, top, X0, X1 } = lay;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = o.accent;
  setSpacing(ctx, 2.2 * u);
  fitFont(ctx, o.title, 600, 24 * u, X1 - X0);
  ctx.fillText(o.title, X0, top + 118 * u);

  setSpacing(ctx, 0);
  ctx.fillStyle = '#fff';
  fitFont(ctx, o.heading, 700, 92 * u, X1 - X0);
  ctx.fillText(o.heading, X0, top + 202 * u);

  ctx.font = font(600, 22 * u);
  const subW = o.showMap ? 560 * u : X1 - X0;
  wrap(ctx, o.subtitle, subW).slice(0, 3)
    .forEach((ln, k) => ctx.fillText(ln, X0, top + 246 * u + k * 32 * u));
}

function drawStat(ctx, x, y, u, value, unit, label, accent) {
  setSpacing(ctx, 0);
  ctx.fillStyle = '#fff';
  ctx.font = font(700, 62 * u);
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(value, x, y);
  const w = ctx.measureText(value).width;
  ctx.font = font(600, 20 * u);
  ctx.fillText(unit, x + w + 6 * u, y);
  ctx.fillStyle = accent;
  setSpacing(ctx, 1.6 * u);
  ctx.font = font(600, 21 * u);
  ctx.fillText(label, x, y + 44 * u);
  setSpacing(ctx, 0);
}

function drawStats(ctx, lay, seg, profile, o) {
  const { u, top, X0, sign } = lay;
  const L = labelsFor(o.lang);
  const e = profile.eleSmooth;
  const y = top + 362 * u;
  const m100 = seg.max100 ||
    steepestWindow(profile, e, seg.i0, seg.i1, Math.min(100, (seg.i1 - seg.i0) * profile.step), sign);
  const stats = [
    [seg.lengthKm.toFixed(2), 'KM', L.len],
    [String(Math.round(seg.gainAbs)), 'M', sign > 0 ? L.up : L.down],
    [String(Math.round(Math.abs(seg.avgGrade))), '%', L.avg],
    [m100 ? String(Math.round(Math.abs(m100.grade))) : '–', '%', L.max(100)],
  ];
  const cols = [0, 213, 425, 638];
  stats.forEach(([v, unit, label], k) => drawStat(ctx, X0 + cols[k] * u, y, u, v, unit, label, o.accent));
}

function drawMiniMap(ctx, lay, profile, seg, accent) {
  const { u, top } = lay;
  const box = { x: 745 * u, y: top + 232 * u, w: 180 * u, h: 110 * u };
  const { lat, lon } = profile;
  const n = lat.length;
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (let i = 0; i < n; i++) {
    if (lat[i] < minLat) minLat = lat[i];
    if (lat[i] > maxLat) maxLat = lat[i];
    if (lon[i] < minLon) minLon = lon[i];
    if (lon[i] > maxLon) maxLon = lon[i];
  }
  const k = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const wDeg = (maxLon - minLon) * k || 1e-6, hDeg = (maxLat - minLat) || 1e-6;
  const sc = Math.min(box.w / wDeg, box.h / hDeg);
  const ox = box.x + (box.w - wDeg * sc) / 2, oy = box.y + (box.h - hDeg * sc) / 2;
  const X = i => ox + (lon[i] - minLon) * k * sc;
  const Y = i => oy + (maxLat - lat[i]) * sc;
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

/** Strategy row: plan pill + context, four plan figures, one line of tactics. */
function drawPlanBand(ctx, lay, seg, plan, o) {
  const { u, top, X0, X1 } = lay;
  const P = planLabelsFor(o.lang), k = plan.kind;
  // pill
  const pill = P.pill(plan.target);
  ctx.font = font(700, 19 * u); setSpacing(ctx, 1.6 * u);
  const pw = ctx.measureText(pill).width + 26 * u, py = top + 452 * u, ph = 32 * u;
  ctx.fillStyle = o.accent;
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(X0, py, pw, ph, 16 * u) : ctx.rect(X0, py, pw, ph); ctx.fill();
  ctx.fillStyle = '#111'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.fillText(pill, X0 + 13 * u, py + ph / 2 + 1 * u);
  // context
  const ctxText = plan.prevCp ? P.ctxPrev(plan.prevCp.gapKm, plan.prevCp.name) : P.ctxStart(seg.startKm);
  ctx.font = font(600, 20 * u); setSpacing(ctx, 0.6 * u); ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText(ctxText, X0 + pw + 16 * u, py + ph / 2 + 1 * u);
  ctx.textBaseline = 'alphabetic';
  // four figures
  const fig = [
    [plan.arriveClock, '', P.arrive[k]],
    [fmtHM(plan.movingSec), '', P.time[k]],
    k === 'climb' && plan.vam ? [String(Math.round(plan.vam)), 'M/H', P.rate] : [fmtMS(plan.paceSec), '/KM', P.pace],
    plan.hrAvg ? [String(plan.hrAvg), 'BPM', P.hr] : [P.modes[plan.mode] || plan.mode, '', P.how],
  ];
  const cols = [0, 213, 425, 638], y = top + 540 * u;
  fig.forEach(([v, unit, label], i) => {
    const x = X0 + cols[i] * u;
    setSpacing(ctx, 0); ctx.fillStyle = '#fff';
    fitFont(ctx, v, 700, 46 * u, 200 * u); ctx.fillText(v, x, y);
    const w = ctx.measureText(v).width;
    if (unit) { ctx.font = font(600, 17 * u); ctx.fillText(unit, x + w + 5 * u, y); }
    ctx.fillStyle = o.accent; setSpacing(ctx, 1.4 * u); ctx.font = font(600, 17 * u);
    ctx.fillText(label, x, y + 30 * u);
  });
  // tactics line
  const T = P.tips, tips = [T[plan.mode] || T.hike];
  if (k === 'climb' && plan.movingSec >= 20 * 60 && plan.gels >= 0.5) tips.push(T.gel(Math.max(1, Math.round(plan.gels))));
  if (plan.capBpm) tips.push(T.cap(plan.capBpm)); else if (plan.hrAvg && fig[3][2] !== P.hr) tips.push(T.hr(plan.hrAvg));
  if (plan.dark) tips.push(T.dark);
  if (plan.weather && plan.weather.apparentC >= 26) tips.push(T.heat);
  plan.insideCps.forEach(n => tips.push(T.cp(n)));
  const line = tips.filter(Boolean).join(' · ');
  setSpacing(ctx, 0.3 * u); ctx.fillStyle = 'rgba(255,255,255,0.92)';
  fitFont(ctx, line, 600, 22 * u, X1 - X0);
  ctx.fillText(line, X0, top + 608 * u);
  setSpacing(ctx, 0);
}

/** Clock ticks under the profile: where the plan puts you every few minutes; arrival and top in accent. */
function drawTicks(ctx, lay, sc, analysis, seg, plan, accent) {
  const { u } = lay, step = analysis.profile.step;
  const xKm = (km) => sc.xOf(Math.round(km * 1000 / step));
  const y = sc.baseY;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const marks = [{ km: seg.startKm, clock: plan.arriveClock, strong: true }, ...plan.ticks, { km: seg.endKm, clock: plan.topClock, strong: true }];
  const placed = [];
  for (const m of marks) {
    const x = xKm(m.km);
    ctx.strokeStyle = m.strong ? accent : 'rgba(255,255,255,0.75)';
    ctx.lineWidth = (m.strong ? 2.4 : 1.6) * u;
    ctx.beginPath(); ctx.moveTo(x, y - 10 * u); ctx.lineTo(x, y + 6 * u); ctx.stroke();
    placed.push({ x, m });
  }
  // labels: strong ones first, then the rest where there is room
  const order = placed.filter(p => p.m.strong).concat(placed.filter(p => !p.m.strong));
  const taken = [];
  for (const p of order) {
    const half = (p.m.strong ? 34 : 28) * u;
    if (taken.some(([a, b]) => p.x + half > a && p.x - half < b)) continue;
    taken.push([p.x - half, p.x + half]);
    ctx.fillStyle = p.m.strong ? accent : 'rgba(255,255,255,0.8)';
    ctx.font = font(p.m.strong ? 700 : 600, (p.m.strong ? 19 : 16) * u);
    ctx.fillText(p.m.clock, p.x, y + 24 * u);
  }
}

const fmtHM = (sec) => { const m = Math.round(sec / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const fmtMS = (sec) => { const s = Math.round(sec); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Scales for the profile chart: shows the segment plus a little context either side. */
function profileScales(lay, seg, profile, H) {
  const { u, top, X0, X1 } = lay;
  const e = profile.eleSmooth;
  const lenM = (seg.i1 - seg.i0) * profile.step;
  const padN = Math.round(Math.max(60, 0.035 * lenM) / profile.step);
  const p0 = Math.max(0, seg.i0 - padN), p1 = Math.min(e.length - 1, seg.i1 + padN);
  const baseY = H - 112 * u;
  const plotTop = top + (lay.planBand ? 650 : 560) * u;
  let eMin = Infinity, eMax = -Infinity;
  for (let i = p0; i <= p1; i++) { if (e[i] < eMin) eMin = e[i]; if (e[i] > eMax) eMax = e[i]; }
  const range = Math.max(eMax - eMin, 20);
  const plotH = baseY - plotTop;
  const minBar = 0.055 * plotH;
  return {
    lenM, p0, p1, baseY, plotH,
    xOf: i => X0 + (i - p0) / (p1 - p0) * (X1 - X0),
    yOf: v => baseY - minBar - (v - eMin) / range * (plotH - minBar),
  };
}

function drawLeadIn(ctx, lay, sc, e, accent) {
  const { u, X0 } = lay;
  ctx.save();
  ctx.setLineDash([10 * u, 8 * u]);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2 * u;
  ctx.beginPath();
  ctx.moveTo(0, sc.yOf(e[sc.p0]) - 0.3 * sc.plotH); ctx.lineTo(X0, sc.yOf(e[sc.p0]));
  ctx.moveTo(0, sc.baseY + 16 * u); ctx.lineTo(X0, sc.baseY);
  ctx.stroke();
  ctx.restore();
}

function drawGradeBars(ctx, lay, sc, profile, classes) {
  const e = profile.eleSmooth;
  const { xOf, yOf, baseY, p0, p1 } = sc;
  const binM = Math.max(profile.step * 2, Math.round(((p1 - p0) * profile.step) / 46 / profile.step) * profile.step);
  const bins = gradeBins(profile, e, p0, p1, binM, classes);
  for (const bn of bins) {
    ctx.fillStyle = lay.sign * bn.grade < 0 ? classes[0].color : classes[bn.cls].color;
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
  for (const bn of bins) {
    ctx.beginPath(); ctx.moveTo(xOf(bn.i0), baseY); ctx.lineTo(xOf(bn.i0), yOf(e[bn.i0])); ctx.stroke();
  }
}

/** White profile line, slightly rough like a torn paper edge. */
function drawProfileLine(ctx, lay, sc, e) {
  const { u } = lay;
  const rnd = prng(7);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 6 * u;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 3.2 * u;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = sc.p0; i <= sc.p1; i++) {
    const y = sc.yOf(e[i]) + rnd() * 1.6 * u;
    i === sc.p0 ? ctx.moveTo(sc.xOf(i), y) : ctx.lineTo(sc.xOf(i), y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Bracket over the steepest window. Returns the bracket's y, or null. */
function drawBracket(ctx, lay, sc, e, win, accent) {
  const { u, top } = lay;
  ctx.font = font(600, 26 * u);
  ctx.textBaseline = 'alphabetic';
  if (!win) return null;
  const bx0 = sc.xOf(win.i0), bx1 = sc.xOf(win.i1);
  let peakY = Infinity;
  for (let i = win.i0; i <= win.i1; i++) peakY = Math.min(peakY, sc.yOf(e[i]));
  const by = Math.max(top + (lay.planBand ? 660 : 470) * u, peakY - 82 * u);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.6 * u;
  ctx.beginPath();
  ctx.moveTo(bx0, by + 14 * u); ctx.lineTo(bx0, by); ctx.lineTo(bx1, by); ctx.lineTo(bx1, by + 14 * u);
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.textAlign = 'center';
  setSpacing(ctx, 1.5 * u);
  const wl = win.lengthM >= 1000
    ? `${(win.lengthM / 1000).toFixed(win.lengthM % 1000 ? 1 : 0)} KM`
    : `${Math.round(win.lengthM)} M`;
  ctx.fillText(`${wl} · ${Math.round(Math.abs(win.grade))}%`, (bx0 + bx1) / 2, by - 14 * u);
  setSpacing(ctx, 0);
  return by;
}

function drawLabels(ctx, lay, sc, e, seg, win, bracketY) {
  const { u, X0, X1, sign } = lay;
  const { xOf, yOf } = sc;

  // elevation at the low and high ends
  ctx.fillStyle = '#fff';
  setSpacing(ctx, 1.2 * u);
  ctx.font = font(600, 24 * u);
  const lowI = sign > 0 ? seg.i0 : seg.i1, highI = sign > 0 ? seg.i1 : seg.i0;
  ctx.textAlign = 'center';
  ctx.fillText(`${Math.round(e[lowI])} M`, Math.max(X0 + 60 * u, xOf(lowI) + 70 * u), yOf(e[lowI]) - 56 * u);
  ctx.textAlign = 'right';
  const hy = bracketY !== null && Math.abs(xOf(highI) - xOf(win.i1)) < 40 * u
    ? bracketY + 46 * u
    : yOf(e[highI]) - 28 * u;
  ctx.fillText(`${Math.round(e[highI])} M`, Math.min(X1, xOf(highI)) - 6 * u, hy);

  // km labels under the baseline
  ctx.font = font(600, 25 * u);
  const ky = sc.baseY + (lay.planBand ? 54 : 44) * u;
  const xs = xOf(seg.i0), xe = xOf(seg.i1);
  ctx.textAlign = 'center';
  ctx.fillText(seg.startKm.toFixed(2), xs, ky);
  ctx.fillText(`${seg.endKm.toFixed(2)} KM`, Math.min(xe, X1 - 50 * u), ky);
  if (win) {
    const xm = xOf(win.i0);
    if (xm - xs > 120 * u && xe - xm > 150 * u) ctx.fillText(win.startKm.toFixed(2), xm, ky);
  }
  setSpacing(ctx, 0);
  ctx.textAlign = 'left';
}

// ------------------------------------------------------------------- entry
/**
 * Render a poster for one segment onto `canvas`.
 * @param {HTMLCanvasElement} canvas
 * @param {import('../core/analyze.js').Analysis} analysis
 * @param {import('../core/stats.js').Segment} seg
 * @param {Partial<typeof POSTER_DEFAULTS>} options
 */
export function renderPoster(canvas, analysis, seg, options = {}) {
  const o = { ...POSTER_DEFAULTS, ...options };
  for (const k of ['title', 'heading', 'subtitle']) o[k] = o[k] ?? '';
  const W = o.width, H = o.height;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const profile = analysis.profile, e = profile.eleSmooth;
  const u = W / 1000;
  const lay = {
    u,
    top: Math.max(0, (H - W) * 0.25),   // push content down on tall formats
    X0: 75 * u, X1: 925 * u,
    sign: seg.type === 'descent' ? -1 : 1,
    planBand: !!(o.showPlan && o.plan),
  };

  drawBackground(ctx, W, H, o);
  drawFrame(ctx, W, H, u);
  drawHeader(ctx, lay, o);
  drawStats(ctx, lay, seg, profile, o);
  if (o.showMap) drawMiniMap(ctx, lay, profile, seg, o.accent);
  if (lay.planBand) drawPlanBand(ctx, lay, seg, o.plan, o);

  const sc = profileScales(lay, seg, profile, H);
  drawLeadIn(ctx, lay, sc, e, o.accent);
  drawGradeBars(ctx, lay, sc, profile, o.classes);
  drawProfileLine(ctx, lay, sc, e);

  const winM = o.windowM === 'auto' ? autoWindow(seg.lengthKm) : +o.windowM;
  const win = steepestWindow(profile, e, seg.i0, seg.i1, Math.min(winM, sc.lenM), lay.sign);
  const bracketY = drawBracket(ctx, lay, sc, e, win, o.accent);
  drawLabels(ctx, lay, sc, e, seg, win, bracketY);
  if (lay.planBand) drawTicks(ctx, lay, sc, analysis, seg, o.plan, o.accent);
  return canvas;
}
