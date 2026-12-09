/** Grade colour classes and grade binning. */

/** Colour classes by absolute grade (%). Edit here to change the palette everywhere. */
export const GRADE_CLASSES = [
  { max: 3, color: '#3a3a3a', label: '< 3%' },
  { max: 6, color: '#2fbf3a', label: '3–6%' },
  { max: 9, color: '#ffd21a', label: '6–9%' },
  { max: 12, color: '#ff8a12', label: '9–12%' },
  { max: 16, color: '#ff2a2a', label: '12–16%' },
  { max: Infinity, color: '#b5002a', label: '≥ 16%' },
];

export function gradeClass(grade, classes = GRADE_CLASSES) {
  const g = Math.abs(grade);
  for (let k = 0; k < classes.length; k++) if (g < classes[k].max) return k;
  return classes.length - 1;
}

export const gradeColor = (grade, classes = GRADE_CLASSES) => classes[gradeClass(grade, classes)].color;

/**
 * Split [i0,i1] into bins of ~binM metres, then merge neighbouring bins
 * that fall in the same colour class.
 * @returns {{i0:number, i1:number, grade:number, cls:number}[]}
 */
export function gradeBins(profile, e, i0, i1, binM, classes = GRADE_CLASSES) {
  const { dist, step } = profile;
  const w = Math.max(1, Math.round(binM / step));
  const grade = (a, b) => (e[b] - e[a]) / (dist[b] - dist[a]) * 100;
  const merged = [];
  for (let a = i0; a < i1; a += w) {
    const b = Math.min(i1, a + w);
    if (b <= a) break;
    const g = grade(a, b);
    const cls = gradeClass(g, classes);
    const last = merged[merged.length - 1];
    if (last && last.cls === cls) {
      last.i1 = b;
      last.grade = grade(last.i0, last.i1);
    } else merged.push({ i0: a, i1: b, grade: g, cls });
  }
  return merged;
}
