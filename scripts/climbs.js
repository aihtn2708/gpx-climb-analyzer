#!/usr/bin/env node
// Print the climb table for a GPX file:  npm run climbs -- path/to/course.gpx [--descents]
import fs from 'node:fs';
import { parseGPX, analyze } from '../src/core/index.js';

const file = process.argv.slice(2).find(a => !a.startsWith('--')) || 'samples/55km-prenn-trail-summit-2026.gpx';
const r = analyze(parseGPX(fs.readFileSync(file, 'utf8')));

console.log(`${r.name}: ${r.totalKm.toFixed(2)} km, +${r.ascent.toFixed(0)} m / -${r.descent.toFixed(0)} m`);
if (r.waypoints.length) console.log('Checkpoints:', r.waypoints.map(w => `${w.name} @${w.km.toFixed(2)}`).join(', '));

const table = (segs) => console.table(segs.slice().sort((a, b) => a.rank - b.rank).map(s => ({
  rank: s.rank,
  km: `${s.startKm.toFixed(2)}–${s.endKm.toFixed(2)}`,
  'len km': s.lengthKm.toFixed(2),
  'Δ m': s.gainAbs.toFixed(0),
  'avg %': Math.abs(s.avgGrade).toFixed(1),
  'max100 %': s.max100 ? Math.abs(s.max100.grade).toFixed(0) : '-',
  'max1k %': s.max1k ? `${Math.abs(s.max1k.grade).toFixed(0)} @${s.max1k.startKm.toFixed(2)}` : '-',
  fiets: s.fiets.toFixed(2),
  cat: s.type === 'climb' ? s.category : '',
})));

console.log('\nClimbs'); table(r.climbs);
if (process.argv.includes('--descents')) { console.log('\nDescents'); table(r.descents); }
