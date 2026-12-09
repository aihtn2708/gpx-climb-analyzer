/** Poster editor: form fields ↔ live canvas preview ↔ PNG download. */
import { renderPoster } from '../poster/render.js';
import { defaultTexts } from '../poster/texts.js';
import { $, downloadBlob, fileStem } from './dom.js';

const STYLE_FIELDS = ['dim', 'size', 'windowM', 'accent', 'showMap'];
const TEXT_FIELDS = ['txtTitle', 'txtHeading', 'txtSubtitle'];

export class PosterPanel {
  constructor() {
    this.canvas = $('posterCanvas');
    this.bg = null;
    this.queued = false;
    STYLE_FIELDS.forEach(id => $(id).addEventListener('input', () => this.draw()));
    TEXT_FIELDS.forEach(id => $(id).addEventListener('input', () => this.draw()));
    $('lang').addEventListener('change', () => this.resetTexts());
    $('resetTextBtn').addEventListener('click', () => this.resetTexts());
    $('bgInput').addEventListener('change', e => e.target.files[0] && this.setBackground(e.target.files[0]));
    $('downloadBtn').addEventListener('click', () => this.download());
  }

  /** Show a segment; texts are regenerated for each new segment. */
  show(analysis, seg) {
    this.analysis = analysis;
    this.seg = seg;
    this.resetTexts();
  }

  resetTexts() {
    if (!this.seg) return;
    const t = defaultTexts(this.analysis, this.seg, $('lang').value);
    $('txtTitle').value = t.title;
    $('txtHeading').value = t.heading;
    $('txtSubtitle').value = t.subtitle;
    this.draw();
  }

  setBackground(file) {
    const img = new Image();
    img.onload = () => { this.bg = img; this.draw(); };
    img.src = URL.createObjectURL(file);
  }

  options() {
    const [width, height] = $('size').value.split('x').map(Number);
    return {
      width, height,
      bg: this.bg,
      dim: +$('dim').value,
      lang: $('lang').value,
      accent: $('accent').value,
      windowM: $('windowM').value,
      showMap: $('showMap').checked,
      title: $('txtTitle').value,
      heading: $('txtHeading').value,
      subtitle: $('txtSubtitle').value,
    };
  }

  /** Coalesce redraws into one per animation frame; wait for the bundled font. */
  draw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(async () => {
      this.queued = false;
      if (!this.seg) return;
      try {
        await Promise.all(['700', '600'].map(w => document.fonts.load(`${w} 40px "Barlow Condensed"`)));
      } catch { /* fall back to system font */ }
      renderPoster(this.canvas, this.analysis, this.seg, this.options());
    });
  }

  download() {
    if (!this.seg) return;
    const s = this.seg;
    const name = `${fileStem(this.analysis.name)}_km${s.startKm.toFixed(1)}-${s.endKm.toFixed(1)}.png`;
    this.canvas.toBlob(blob => downloadBlob(blob, name), 'image/png');
  }
}
