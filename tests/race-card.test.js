import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGPX, analyze, planRace, planRecord } from '../src/core/index.js';
import { toRaceCardHTML, profileSVG, shortName, CARD_SIZES } from '../src/core/race-card.js';

const prenn = analyze(parseGPX(fs.readFileSync(new URL('../samples/55km-prenn-trail-summit-2026.gpx', import.meta.url), 'utf8')));
const plan = planRace(prenn, { targetSec: 9 * 3600, timeLimitSec: 18 * 3600 });
const rec = planRecord(prenn, plan, { cutoffs: { 'CP 14': '11:30' } });

test('short station names for the tiny card', () => {
  assert.equal(shortName('CP C2'), 'C2');
  assert.equal(shortName('CP15'), '15');
  assert.equal(shortName('Về đích'), 'Về đích');
});

test('profile SVG: every station marked with its planned clock', () => {
  const svg = profileSVG(prenn, rec, plan);
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  for (const s of rec.stations) assert.ok(svg.includes(s.arriveClock), s.name);
  assert.equal((svg.match(/class="cp"/g) || []).length, rec.stations.length);
});

test('card in every size: page size, front + back, station rows, gels', () => {
  for (const size of Object.keys(CARD_SIZES)) {
    const html = toRaceCardHTML(prenn, plan, rec, { size, gelCarbs: 30 });
    assert.match(html, /^<!DOCTYPE html>/);
    assert.ok(html.includes(size === 'a4fold' ? 'size: A4 portrait' : `size: ${CARD_SIZES[size].w}mm ${CARD_SIZES[size].h}mm`), size);
    assert.equal((html.match(/class="card front"/g) || []).length, 1);
    assert.equal((html.match(/class="card back"/g) || []).length, 1);
    assert.ok(html.includes('11:30'), 'cut-off shown');
    assert.ok(html.includes('gel = 30 g'), 'gel size used');
  }
  assert.ok(!toRaceCardHTML(prenn, plan, rec, { size: 'a7' }).includes('class="lines"'), 'A7 drops the notes lines');
  assert.ok(toRaceCardHTML(prenn, plan, rec, { fontBase: '/fonts/' }).includes('url("/fonts/barlow-condensed-vietnamese-700-normal.woff2")'));
});
