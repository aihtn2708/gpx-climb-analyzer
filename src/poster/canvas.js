/** Small Canvas 2D helpers shared by the poster renderer. */

export const FONT = '"Barlow Condensed", "Roboto Condensed", "Arial Narrow", sans-serif';

export const font = (weight, px) => `${weight} ${px}px ${FONT}`;

/** letterSpacing is supported in Chromium/Firefox; ignored elsewhere. */
export function setSpacing(ctx, px) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = px + 'px';
}

/** Set the largest font size ≤ size at which `text` fits in maxW. */
export function fitFont(ctx, text, weight, size, maxW) {
  let s = size;
  ctx.font = font(weight, s);
  while (ctx.measureText(text).width > maxW && s > 8) ctx.font = font(weight, --s);
  return s;
}

/** Greedy word wrap with the current font. */
export function wrap(ctx, text, maxW) {
  const lines = [];
  let line = '';
  for (const w of text.split(/\s+/)) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/** Deterministic PRNG (Park–Miller) in [-0.5, 0.5). */
export function prng(seed = 7) {
  return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
}

let grainTile = null;
/** Film-grain pattern (256px tile, generated once). */
export function grainPattern(ctx) {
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
