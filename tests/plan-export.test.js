import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGPX, analyze, planRace } from '../src/core/index.js';
import { planRecord, toJSON, toCSV, toMarkdown, toGPX, toHTML, exportPlan, planFileStem, PLAN_FORMAT_VERSION } from '../src/core/plan-export.js';

const gpxIn = parseGPX(fs.readFileSync(new URL('../samples/55km-prenn-trail-summit-2026.gpx', import.meta.url), 'utf8'));
const prenn = analyze(gpxIn);
const plan = planRace(prenn, { targetSec: 9 * 3600, timeLimitSec: 18 * 3600, stationTypes: { 'CP C2': 'major' }, lang: 'en' });
const rec = planRecord(prenn, plan, { cutoffs: { 'CP 14': '11:30' }, generatedAt: '2026-12-16T00:00:00Z' });

test('record: plain, versioned, consistent with the plan', () => {
  assert.equal(rec.version, PLAN_FORMAT_VERSION);
  assert.equal(rec.stations.length, plan.legs.length);
  assert.equal(rec.summary.finish, '9:00');
  assert.equal(rec.stations.at(-1).arriveClock, '14:00');
  assert.equal(rec.stations.find(s => s.name === 'CP C2').type, 'major');
  assert.equal(rec.stations.find(s => s.name === 'CP 14').cutoff, '11:30');
  const s = rec.stations[0];
  assert.ok(s.leaveClock > s.arriveClock, 'leave after arrive');
  // survives a JSON round trip unchanged (no functions / typed arrays)
  assert.deepEqual(JSON.parse(toJSON(rec)), rec);
});

test('CSV: one row per station, climb, descent and km; quoted cells', () => {
  const csv = toCSV(rec), lines = csv.trim().split('\n');
  assert.ok(csv.startsWith('\ufeff'));
  assert.equal(lines.length, 1 + rec.stations.length + rec.climbs.length + rec.descents.length + rec.splits.length);
  assert.ok(lines.some(l => l.startsWith('station,CP C2,major,')));
});

test('Markdown: title, advice and the station table', () => {
  const md = toMarkdown(rec);
  assert.match(md, /^# Race plan: 55km - Prenn Trail Summit 2026 — SUB 9:00/);
  assert.match(md, /\| CP L1 → \*\*CP C1\*\* \|/);
  assert.equal((md.match(/^\d+\. /gm) || []).length, rec.advice.length);
});

test('GPX: valid structure, one waypoint per station + climbs + finish, parses back', () => {
  const gpx = toGPX(prenn, plan, rec, { points: gpxIn.points });
  assert.match(gpx, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<gpx version="1.1"/);
  const names = [...gpx.matchAll(/<wpt[^>]*>.*?<name>([^<]*)<\/name>/g)].map(m => m[1]);
  assert.equal(names.length, (rec.stations.length - 1) + rec.climbs.length + 1);
  assert.ok(names.includes('CP C2 08:11') || names.some(n => /^CP C2 \d\d:\d\d$/.test(n)));
  const back = parseGPX(gpx);
  assert.ok(back.points.length > 2000);
  const again = analyze(back);
  assert.ok(Math.abs(again.totalKm - prenn.totalKm) < 0.01, 'same course length');
  assert.equal(again.climbs.length, prenn.climbs.length, 'same climbs');
  // without the original points it falls back to the 10 m grid
  assert.ok(Math.abs(analyze(parseGPX(toGPX(prenn, plan, rec))).totalKm - prenn.totalKm) < 0.5);
});

test('HTML report: self-contained, escaped, optional chart', () => {
  const html = toHTML({ ...rec, course: { ...rec.course, name: '<script>x</script>' } }, { chartPng: 'data:image/png;base64,AAAA' });
  assert.match(html, /^<!DOCTYPE html>/);
  assert.ok(!html.includes('<script>x</script>') && html.includes('&lt;script&gt;'));
  assert.match(html, /<img class="chart" src="data:image\/png;base64,AAAA"/);
  assert.ok(!/window\.print/.test(html));
  assert.ok(/window\.print/.test(toHTML(rec, { autoPrint: true })));
});

test('exportPlan dispatch and file name', () => {
  for (const f of ['json', 'csv', 'md', 'gpx', 'html']) assert.ok(exportPlan(f, prenn, plan, rec).length > 100, f);
  assert.throws(() => exportPlan('docx', prenn, plan, rec), /Unknown export format/);
  assert.equal(planFileStem(rec), '55km_Prenn_Trail_Summit_2026_plan_9h00');
});
