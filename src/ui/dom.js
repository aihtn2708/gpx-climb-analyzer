/** DOM helpers. */

export const $ = (id) => document.getElementById(id);

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escape text that comes from a GPX file before it goes into innerHTML. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

/** Show/hide the status banner. */
export function status(msg, isError = false) {
  const el = $('status');
  el.hidden = !msg;
  if (!msg) return;
  el.textContent = msg;
  el.classList.toggle('error', isError);
}

/** Trigger a download of a Blob. */
export function downloadBlob(blob, fileName) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Safe file-name stem from a course name. */
export const fileStem = (name) => (name || 'course').replace(/[^\w\-]+/g, '_');

/** Resize a canvas for crisp drawing at devicePixelRatio; returns a ctx in CSS pixels. */
export function hiDpiContext(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  return { ctx, W, H };
}
