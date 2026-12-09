/** Build synthetic GPX points along a meridian from an elevation function of distance (m). */
export function synthPoints(totalM, eleAt, stepM = 20) {
  const pts = [];
  for (let m = 0; m <= totalM; m += stepM) pts.push({ lat: 11.9 + m / 111320, lon: 108.4, ele: eleAt(m) });
  return pts;
}

export const near = (actual, expected, tol) => Math.abs(actual - expected) <= tol;
