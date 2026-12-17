#!/usr/bin/env node
// Race plan for a SUB target:  npm run plan -- [course.gpx] --target 9:00 [--start 05:00] [--stops racer|typical|relaxed] [--stop 2] [--limit 18:00] [--fatigue 10] [--tech mixed] [--climb -1..1] [--date YYYY-MM-DD] [--utc 7] [--lock 'CP C2=1:10'] [--checkin 'CP C2=08:40'] [--lang en] [--format json|csv|md|gpx|html] [--out file|-]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGPX, analyze, planRace, parseDuration, fmtDuration, fmtPace, planRecord, exportPlan, EXPORT_FORMATS, planFileStem, toRaceCardHTML, CARD_SIZES, projectFromCheckpoint, elapsedFromClock, FINISH_KEY, improvementPlan, parseRaceTime } from '../src/core/index.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i > -1 ? args[i + 1] : def; };
const file = args.find((a, i) => !a.startsWith('--') && !(i && args[i - 1].startsWith('--'))) || 'samples/55km-prenn-trail-summit-2026.gpx';
const target = opt('target');
if (!target) { console.error('Usage: npm run plan -- [course.gpx] --target 9:00 [--start 05:00] [--stops racer|typical|relaxed] [--stop <min, fixed>] [--limit 18:00] [--fatigue 10] [--tech smooth|mixed|technical] [--climb -1|0|1] [--date YYYY-MM-DD] [--utc 7] [--lock "CP C2=1:10"] [--checkin "CP C2=08:40"] [--weight 62 --pack 2.5 --sex f|m --age 35 --hrrest 52 --hrmax 186 --vo2max 50 --recent 10=48:00 [--recent-type trail --recent-dplus 1500] --hrcap auto|150 --weeks 12] [--lang vi|en] [--format json|csv|md|gpx|html|card] [--card a6|a7|a4fold] [--gel 25] [--out file|-]'); process.exit(1); }

const gpx = parseGPX(fs.readFileSync(file, 'utf8'));
const r = analyze(gpx);
const course = r;
const p = planRace(r, {
  targetSec: parseDuration(target), startTime: opt('start', '05:00'), stopProfile: opt('stops', 'typical'),
  stopSec: opt('stop') != null ? +opt('stop') * 60 : null, timeLimitSec: opt('limit') ? parseDuration(opt('limit')) : null,
  fatigue: +opt('fatigue', 10) / 100, technicality: opt('tech', 'mixed'), lang: opt('lang', 'en'),
  runner: (opt('weight') || opt('vo2max') || opt('recent') || opt('hrrest') || opt('age')) ? {
    weightKg: +opt('weight', 0) || null, packKg: +opt('pack', 2.5), age: +opt('age', 0) || null, sex: opt('sex', null),
    hrRest: +opt('hrrest', 0) || null, hrMax: +opt('hrmax', 0) || null, vo2max: +opt('vo2max', 0) || null,
    // --recent 10=48:00 | hm=1:50 | 30=4:30:00 --recent-type trail --recent-dplus 1500
    recent: opt('recent') ? (([km, t]) => {
      const d = /^hm$/i.test(km) ? 21.0975 : /^m$/i.test(km) ? 42.195 : +km, type = opt('recent-type', 'road');
      return { type, km: d, dplus: +opt('recent-dplus', 0), sec: parseRaceTime(t, d, type) };
    })(opt('recent').split('=')) : null,
  } : null,
  hrCap: opt('hrcap') ? (opt('hrcap') === 'auto' ? 'auto' : +opt('hrcap')) : null,
  climbEffort: +opt('climb', 0), date: opt('date', null), utcOffset: opt('utc') != null ? +opt('utc') : null,
  legTimes: Object.fromEntries(args.flatMap((a, i) => (a === '--lock' ? [args[i + 1]] : [])).map(v => v.split('='))
    .map(([k, t]) => [/^(finish|đích)$/i.test(k.trim()) ? FINISH_KEY : k.trim(), parseDuration(t)])),
});
// --checkin "CP C2=08:40": where you are vs the plan, and the new ETAs
if (opt('checkin')) {
  const [k, t] = opt('checkin').split('=');
  const pr = projectFromCheckpoint(p, k.trim(), elapsedFromClock(p.options.startTime, t.trim()));
  console.log(`${pr.name}: ${pr.deltaSec <= 0 ? 'ahead' : 'behind'} ${fmtDuration(Math.abs(pr.deltaSec))} · pace ×${pr.ratio.toFixed(2)} · finish ~${pr.finishClock}`);
  for (const r of pr.rows) console.log(`  ${r.name.padEnd(10)} plan ${r.plannedClock}  →  ${r.projectedClock}`);
  process.exit(0);
}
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
if (p.physio) {
  const ph = p.physio, r = ph.runner;
  console.log(`Runner: ${[r.vo2max && `VO2max ${r.vo2max.toFixed(1)} (${r.vo2Source})`, r.hrMax && `HRmax ${r.hrMax}`, ph.predictedSec && `fitness estimate ${fmtDuration(ph.predictedSec)}`,
    ph.hrAvg && `avg HR ~${ph.hrAvg}`, ph.capBpm && `cap ${ph.capBpm}${ph.capOk === false ? ' (not reachable, ignored)' : ''}`, ph.kcal && `${Math.round(ph.kcal)} kcal`].filter(Boolean).join(' · ')}`);
  // target faster than the fitness estimate → improvement plan (--weeks N, default from --date, else 12)
  const imp = r.hasFitness ? improvementPlan(course, p.options, { weeks: opt('weeks') ? +opt('weeks') : undefined, today: new Date().toISOString().slice(0, 10) }) : null;
  if (imp && imp.needed) {
    console.log(`\nImprovement plan: target ${fmtDuration(imp.targetSec)} is ${(imp.gapPct * 100).toFixed(1)}% faster than ${fmtDuration(imp.predictedSec)}`);
    for (const l of imp.levers) console.log(`  ${l.key.padEnd(10)} −${Math.round(l.savedSec / 60)} min → ${fmtDuration(l.toSec)}`);
    const a = imp.aerobic;
    console.log(`  aerobic    VO2max ${imp.vo2max.toFixed(1)} → ${a.vo2Needed ? a.vo2Needed.toFixed(1) : '> +60%'} (+${((a.gainPct || 0) * 100).toFixed(1)}%; reachable in ${imp.weeks} weeks: +${(a.reachablePct * 100).toFixed(1)}%)`);
    console.log(imp.feasible ? `  → feasible in ${imp.weeks} weeks` : `  → not feasible in ${imp.weeks} weeks (needs ~${a.weeksNeeded}); realistic target ${fmtDuration(imp.realisticSec)}`);
    console.log('  phases: ' + imp.phases.map(ph => `${ph.key} ${ph.weeks} wk (D+ ${ph.dplusWeek} m/wk, long ${ph.longRunH} h)`).join(' · '));
  }
}
console.log('\nAid stations');
console.table(p.legs.map(l => ({ to: l.to, type: l.stationType || '', stop: l.stopSec ? (l.stopSec / 60).toFixed(1) : '', km: l.endKm.toFixed(1), 'D+': Math.round(l.up), 'D-': Math.round(l.down), moving: fmtDuration(l.movingSec), pace: fmtPace(l.paceSec), arrive: l.arriveClock, 'carry ml': Math.ceil(l.fuel.fluidMl / 50) * 50 })));
console.log('Climbs');
console.table(p.climbs.map(c => ({ rank: c.rank, km: `${c.startKm.toFixed(1)}–${c.endKm.toFixed(1)}`, gain: Math.round(c.gain), 'avg %': Math.abs(c.avgGrade).toFixed(1), time: fmtDuration(c.sec), 'm/h': Math.round(c.vam), how: c.mode, at: c.arriveClock })));
console.log('Advice');
p.advice.forEach((a, i) => console.log(`${i + 1}. [${a.kind}] ${a.text}`));
