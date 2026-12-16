#!/usr/bin/env node
// Race plan for a SUB target:  npm run plan -- [course.gpx] --target 9:00 [--start 05:00] [--stops racer|typical|relaxed] [--stop 2] [--limit 18:00] [--fatigue 10] [--tech mixed] [--lang en] [--format json|csv|md|gpx|html] [--out file|-]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGPX, analyze, planRace, parseDuration, fmtDuration, fmtPace, planRecord, exportPlan, EXPORT_FORMATS, planFileStem, toRaceCardHTML, CARD_SIZES } from '../src/core/index.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i > -1 ? args[i + 1] : def; };
const file = args.find((a, i) => !a.startsWith('--') && !(i && args[i - 1].startsWith('--'))) || 'samples/55km-prenn-trail-summit-2026.gpx';
const target = opt('target');
if (!target) { console.error('Usage: npm run plan -- [course.gpx] --target 9:00 [--start 05:00] [--stops racer|typical|relaxed] [--stop <min, fixed>] [--limit 18:00] [--fatigue 10] [--tech smooth|mixed|technical] [--lang vi|en] [--format json|csv|md|gpx|html|card] [--card a6|a7|a4fold] [--gel 25] [--out file|-]'); process.exit(1); }

const gpx = parseGPX(fs.readFileSync(file, 'utf8'));
const r = analyze(gpx);
const p = planRace(r, {
  targetSec: parseDuration(target), startTime: opt('start', '05:00'), stopProfile: opt('stops', 'typical'),
  stopSec: opt('stop') != null ? +opt('stop') * 60 : null, timeLimitSec: opt('limit') ? parseDuration(opt('limit')) : null,
  fatigue: +opt('fatigue', 10) / 100, technicality: opt('tech', 'mixed'), lang: opt('lang', 'en'),
});
const s = p.summary;

// --format json|csv|md|gpx|html [--out file]  → write the plan instead of printing tables
const format = opt('format');
if (format) {
  if (format === 'card') {
    const size = opt('card', 'a6');
    if (!CARD_SIZES[size]) { console.error(`Unknown --card ${size}. Use: ${Object.keys(CARD_SIZES).join(', ')}`); process.exit(1); }
    const rec = planRecord(r, p);
    const fonts = 'file://' + path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts') + '/';
    const html = toRaceCardHTML(r, p, rec, { size, gelCarbs: +opt('gel', 25), fontBase: fonts });
    const file = opt('out') || `${planFileStem(rec)}_card_${size}.html`;
    if (file === '-') process.stdout.write(html); else { fs.writeFileSync(file, html); console.error(`wrote ${file} — open it in a browser and print (actual size, no margins)`); }
    process.exit(0);
  }
  if (!EXPORT_FORMATS[format]) { console.error(`Unknown --format ${format}. Use: ${Object.keys(EXPORT_FORMATS).join(', ')}`); process.exit(1); }
  const rec = planRecord(r, p);
  const text = exportPlan(format, r, p, rec, format === 'gpx' ? { points: gpx.points } : {});
  const out = opt('out');
  if (out === '-') process.stdout.write(text);
  else {
    const file = out || `${planFileStem(rec)}.${EXPORT_FORMATS[format].ext}`;
    fs.writeFileSync(file, text);
    console.error(`wrote ${file} (${(Buffer.byteLength(text) / 1024).toFixed(0)} KB)`);
  }
  process.exit(0);
}
console.log(`${r.name}: SUB ${fmtDuration(s.finishSec)} → finish ${s.finishClock} · stops ${fmtDuration(s.stopsSec)} (${(s.stopShare * 100).toFixed(1)}%) · flat-equivalent ${fmtPace(s.flatPaceSec)}/km · avg ${fmtPace(s.avgPaceSec)}/km · ${s.kmEffort.toFixed(1)} km-effort`);
console.log('\nAid stations');
console.table(p.legs.map(l => ({ to: l.to, type: l.stationType || '', stop: l.stopSec ? (l.stopSec / 60).toFixed(1) : '', km: l.endKm.toFixed(1), 'D+': Math.round(l.up), 'D-': Math.round(l.down), moving: fmtDuration(l.movingSec), pace: fmtPace(l.paceSec), arrive: l.arriveClock, 'carry ml': Math.ceil(l.fuel.fluidMl / 50) * 50 })));
console.log('Climbs');
console.table(p.climbs.map(c => ({ rank: c.rank, km: `${c.startKm.toFixed(1)}–${c.endKm.toFixed(1)}`, gain: Math.round(c.gain), 'avg %': Math.abs(c.avgGrade).toFixed(1), time: fmtDuration(c.sec), 'm/h': Math.round(c.vam), how: c.mode, at: c.arriveClock })));
console.log('Advice');
p.advice.forEach((a, i) => console.log(`${i + 1}. [${a.kind}] ${a.text}`));
