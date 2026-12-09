/** Full-course elevation chart: grade colours, segment bands, checkpoints, hover + click. */
import { GRADE_CLASSES, gradeBins } from '../core/grades.js';
import { indexAtKm } from '../core/profile.js';
import { hiDpiContext } from './dom.js';

const PAD = { l: 44, r: 10, t: 16, b: 26 };
const ACCENT_BAND = 'rgba(215,242,58,0.14)';

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}

export class ProfileChart {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {HTMLElement} tip
   * @param {{onHover?: (i:number|null) => void, onPick?: (seg) => void}} handlers
   */
  constructor(canvas, tip, { onHover, onPick } = {}) {
    this.canvas = canvas;
    this.tip = tip;
    this.geom = null;
    canvas.addEventListener('mousemove', (e) => this.#move(e, onHover));
    canvas.addEventListener('mouseleave', () => { tip.hidden = true; onHover && onHover(null); });
    canvas.addEventListener('click', (e) => {
      const i = this.#indexAt(e);
      const hit = i < 0 ? null : this.segs.find(s => i >= s.i0 && i <= s.i1);
      if (hit && onPick) onPick(hit);
    });
    window.addEventListener('resize', () => this.draw());
  }

  setData(analysis, segs) { this.analysis = analysis; this.segs = segs; }
  setSelected(seg) { this.selected = seg; this.draw(); }

  draw() {
    const r = this.analysis;
    if (!r) return;
    const { ctx, W, H } = hiDpiContext(this.canvas);
    const prof = r.profile, e = prof.eleSmooth, n = e.length;
    const range = Math.max(10, r.maxEle - r.minEle);
    const lo = r.minEle - range * 0.08, hi = r.maxEle + range * 0.08;
    const x = i => PAD.l + (i / (n - 1)) * (W - PAD.l - PAD.r);
    const y = v => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
    const plotH = H - PAD.t - PAD.b;
    this.geom = { x, y, W, n };

    this.#grid(ctx, r, x, y, lo, hi, W, H);
    this.#bands(ctx, x, plotH);
    this.#area(ctx, prof, e, x, y, y(lo));
    this.#labels(ctx, x, y);
    this.#checkpoints(ctx, r, x, plotH);
  }

  #grid(ctx, r, x, y, lo, hi, W, H) {
    ctx.strokeStyle = '#2a312c'; ctx.fillStyle = '#8f9a92'; ctx.font = '11px system-ui'; ctx.lineWidth = 1;
    const eStep = niceStep((hi - lo) / 4);
    for (let v = Math.ceil(lo / eStep) * eStep; v <= hi; v += eStep) {
      ctx.beginPath(); ctx.moveTo(PAD.l, y(v)); ctx.lineTo(W - PAD.r, y(v)); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(Math.round(v), PAD.l - 6, y(v) + 4);
    }
    const kStep = niceStep(r.totalKm / 8);
    ctx.textAlign = 'center';
    for (let k = 0; k <= r.totalKm + 1e-9; k += kStep) {
      ctx.fillText(k.toFixed(kStep < 1 ? 1 : 0), x(indexAtKm(r.profile, k)), H - 8);
    }
  }

  #bands(ctx, x, plotH) {
    const band = (s, color) => { ctx.fillStyle = color; ctx.fillRect(x(s.i0), PAD.t, x(s.i1) - x(s.i0), plotH); };
    for (const s of this.segs) band(s, s === this.selected ? ACCENT_BAND : 'rgba(255,255,255,0.04)');
    if (this.selected && !this.segs.includes(this.selected)) band(this.selected, ACCENT_BAND); // custom range
  }

  #area(ctx, prof, e, x, y, base) {
    const n = e.length;
    const binM = Math.max(prof.step, Math.round(prof.total / 500 / prof.step) * prof.step);
    for (const b of gradeBins(prof, e, 0, n - 1, binM)) {
      ctx.fillStyle = b.grade < 0 ? 'rgba(90,100,95,0.55)' : GRADE_CLASSES[b.cls].color;
      ctx.beginPath(); ctx.moveTo(x(b.i0), base);
      for (let i = b.i0; i <= b.i1; i++) ctx.lineTo(x(i), y(e[i]));
      ctx.lineTo(x(b.i1), base); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < n; i++) i ? ctx.lineTo(x(i), y(e[i])) : ctx.moveTo(x(i), y(e[i]));
    ctx.stroke();
  }

  #labels(ctx, x, y) {
    ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
    for (const s of this.segs) {
      if (s.type !== 'climb') continue;
      ctx.fillStyle = s === this.selected ? '#d7f23a' : '#e9ece8';
      ctx.fillText('#' + s.rank, (x(s.i0) + x(s.i1)) / 2, Math.max(12, y(Math.max(s.startEle, s.endEle)) - 8));
    }
  }

  #checkpoints(ctx, r, x, plotH) {
    ctx.fillStyle = '#8ac4ff'; ctx.font = '10px system-ui';
    for (const w of r.waypoints) {
      const xi = x(indexAtKm(r.profile, w.km));
      ctx.fillRect(xi - 0.5, PAD.t, 1, plotH);
      ctx.save(); ctx.translate(xi + 3, PAD.t + 2); ctx.rotate(Math.PI / 2); ctx.textAlign = 'left'; ctx.fillText(w.name, 0, 0); ctx.restore();
    }
  }

  #indexAt(evt) {
    if (!this.geom) return -1;
    const px = evt.clientX - this.canvas.getBoundingClientRect().left;
    const t = (px - PAD.l) / (this.geom.W - PAD.l - PAD.r);
    return t < 0 || t > 1 ? -1 : Math.round(t * (this.geom.n - 1));
  }

  #move(evt, onHover) {
    const i = this.#indexAt(evt);
    if (i < 0) { this.tip.hidden = true; onHover && onHover(null); return; }
    const prof = this.analysis.profile, e = prof.eleSmooth;
    const w = Math.max(1, Math.round(50 / prof.step));
    const a = Math.max(0, i - w), b = Math.min(e.length - 1, i + w);
    const g = (e[b] - e[a]) / (prof.dist[b] - prof.dist[a]) * 100;
    this.tip.hidden = false;
    this.tip.style.left = this.geom.x(i) + 'px';
    this.tip.style.top = this.geom.y(e[i]) + 'px';
    this.tip.textContent = `km ${(prof.dist[i] / 1000).toFixed(2)} · ${Math.round(e[i])} m · ${g.toFixed(1)}%`;
    onHover && onHover(i);
  }
}
