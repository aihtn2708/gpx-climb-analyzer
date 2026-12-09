/** Analysis settings form. */
import { DEFAULT_OPTIONS } from '../core/analyze.js';
import { $ } from './dom.js';

const FIELDS = {
  optStep: ['step', 2],
  optSmooth: ['smoothM', 0],
  optTol: ['tol', 1],
  optMinGain: ['minGain', 1],
  optMinGrade: ['minGrade', 0],
};

/** Read analysis options from the settings form (falls back to defaults). */
export function readOptions() {
  const opts = {};
  for (const [id, [key, min]] of Object.entries(FIELDS)) {
    const v = parseFloat($(id).value);
    opts[key] = Math.max(min, isFinite(v) ? v : DEFAULT_OPTIONS[key]);
  }
  return opts;
}

export const includeDescents = () => $('optDescents').checked;
