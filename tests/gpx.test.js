import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGPX } from '../src/core/gpx.js';

test('parses track points, elevation, waypoints and track name', () => {
  const g = parseGPX(`<gpx><metadata><name>Meta</name></metadata>
    <wpt lat="10.1" lon="106.1"><name>CP 1</name></wpt><wpt lat="0" lon="0"><ele>0</ele></wpt>
    <trk><name>My Trail</name><trkseg>
      <trkpt lat="10.0" lon="106.0"><ele>5.5</ele><time>2026-01-01T00:00:00Z</time></trkpt>
      <trkpt lat="10.001" lon="106.001"><ele>7</ele></trkpt>
    </trkseg></trk></gpx>`);
  assert.equal(g.name, 'My Trail');
  assert.deepEqual(g.points, [{ lat: 10, lon: 106, ele: 5.5 }, { lat: 10.001, lon: 106.001, ele: 7 }]);
  assert.deepEqual(g.waypoints, [{ lat: 10.1, lon: 106.1, name: 'CP 1' }], 'unnamed waypoints are dropped');
});

test('falls back to route points; handles CDATA, entities, attribute order, missing ele', () => {
  const g = parseGPX(`<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><rte><name><![CDATA[My & Route]]></name>
    <rtept lat='10.0' lon='106.0'><ele>5</ele></rtept><rtept lon="106.001" lat="10.001"/></rte></gpx>`);
  assert.equal(g.points.length, 2);
  assert.equal(g.points[1].ele, null);
  assert.equal(g.points[1].lat, 10.001);
  assert.equal(g.name, 'My & Route');
});

test('namespaced elevation tags', () => {
  const g = parseGPX('<gpx><trk><trkseg><trkpt lat="1" lon="2"><gpx:ele>12</gpx:ele></trkpt><trkpt lat="1.001" lon="2"><gpx:ele>13</gpx:ele></trkpt></trkseg></trk></gpx>');
  assert.deepEqual(g.points.map(p => p.ele), [12, 13]);
});

test('rejects files without points', () => {
  assert.throws(() => parseGPX('hello'), /Not a GPX/);
  assert.throws(() => parseGPX('<gpx></gpx>'), /No track or route points/);
});
