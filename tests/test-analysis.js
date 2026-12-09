// Run: node tests/test-analysis.js [path/to/file.gpx]
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const GCA = require('../js/analysis.js');

// 1. Synthetic profile: flat 1 km, climb 2 km @ 10%, flat 1 km
(function () {
  const pts = [];
  for (let m = 0; m <= 4000; m += 20) {
    const ele = m < 1000 ? 500 : m < 3000 ? 500 + (m - 1000) * 0.10 : 700;
    pts.push({ lat: 11.9 + m / 111320, lon: 108.4, ele });
  }
  const r = GCA.analyze({ points: pts, waypoints: [] });
  assert.strictEqual(r.climbs.length, 1, 'one climb');
  const c = r.climbs[0];
  assert(Math.abs(c.lengthKm - 2) < 0.15, 'length ~2km, got ' + c.lengthKm);
  assert(Math.abs(c.gainAbs - 200) < 5, 'gain ~200m, got ' + c.gainAbs);
  assert(Math.abs(c.avgGrade - 10) < 0.8, 'avg ~10%, got ' + c.avgGrade);
  assert(Math.abs(c.max1k.grade - 10) < 0.5, 'max1k ~10%');
  console.log('✓ synthetic 10% climb');
})();

// 2. GPX parsing with namespaces, CDATA, route fallback
(function () {
  const xml = `<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><rte><name><![CDATA[My & Route]]></name>
  <rtept lat='10.0' lon='106.0'><ele>5</ele></rtept><rtept lon="106.001" lat="10.001"/></rte></gpx>`;
  const g = GCA.parseGPX(xml);
  assert.strictEqual(g.points.length, 2);
  assert.strictEqual(g.points[1].ele, null);
  assert.strictEqual(g.name, 'My & Route');
  console.log('✓ GPX parsing (route, CDATA, attribute order, missing ele)');
})();

// 3. Demo course / user file
const file = process.argv[2] || path.join(__dirname, '../samples/55km-prenn-trail-summit-2026.gpx');
const g = GCA.parseGPX(fs.readFileSync(file, 'utf8'));
const r = GCA.analyze(g);
console.log(`\n${g.name}: ${r.totalKm.toFixed(2)} km, +${r.ascent.toFixed(0)} m / -${r.descent.toFixed(0)} m, waypoints: ${r.waypoints.map(w => w.name + '@' + w.km.toFixed(2)).join(', ')}`);
const rows = r.climbs.slice().sort((a, b) => a.rank - b.rank).map(c => ({
  rank: c.rank, km: `${c.startKm.toFixed(2)}–${c.endKm.toFixed(2)}`, len: c.lengthKm.toFixed(2),
  gain: c.gainAbs.toFixed(0), avg: c.avgGrade.toFixed(1), max100: c.max100 ? c.max100.grade.toFixed(0) : '-',
  max1k: c.max1k ? `${c.max1k.grade.toFixed(0)} @${c.max1k.startKm.toFixed(2)}` : '-', fiets: c.fiets.toFixed(2), cat: c.category,
}));
console.table(rows);
console.log('descents:', r.descents.length);
