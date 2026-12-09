/**
 * Dependency-free GPX parser (works in the browser and in Node).
 * Regex based on purpose: tolerant of namespaces, attribute order and CDATA,
 * and fast on multi-MB files.
 */

/**
 * @typedef {{lat:number, lon:number, ele:number|null}} GpxPoint
 * @typedef {{lat:number, lon:number, name:string}} GpxWaypoint
 * @typedef {{name:string, points:GpxPoint[], waypoints:GpxWaypoint[]}} Gpx
 */

export function decodeXml(s) {
  if (!s) return '';
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')
    .trim();
}

function numAttr(attrs, name) {
  const m = attrs.match(new RegExp('\\b' + name + '\\s*=\\s*["\']([^"\']+)["\']'));
  return m ? parseFloat(m[1]) : NaN;
}

function childText(body, name) {
  if (!body) return null;
  const m = body.match(new RegExp('<(?:\\w+:)?' + name + '\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?' + name + '\\s*>'));
  return m ? decodeXml(m[1]) : null;
}

function collect(text, tagName) {
  const out = [];
  const re = new RegExp('<' + tagName + '\\b([^>]*?)(?:/>|>([\\s\\S]*?)</' + tagName + '\\s*>)', 'g');
  let m;
  while ((m = re.exec(text))) {
    const lat = numAttr(m[1], 'lat');
    const lon = numAttr(m[1], 'lon');
    if (!isFinite(lat) || !isFinite(lon)) continue;
    const eleStr = childText(m[2], 'ele');
    const ele = eleStr !== null && eleStr !== '' && isFinite(parseFloat(eleStr)) ? parseFloat(eleStr) : null;
    out.push({ lat, lon, ele, name: childText(m[2], 'name') || '' });
  }
  return out;
}

function trackName(text) {
  const sources = [
    [/<trk\b[^>]*>([\s\S]*?)<trkseg/, 1],
    [/<metadata\b[^>]*>([\s\S]*?)<\/metadata>/, 1],
    [/<rte\b[^>]*>([\s\S]*?)<rtept/, 1],
  ];
  for (const [re] of sources) {
    const m = text.match(re);
    const name = m && childText(m[1], 'name');
    if (name) return name;
  }
  return '';
}

/**
 * Parse GPX text. Uses track points (trkpt), falling back to route points (rtept).
 * @param {string} text
 * @returns {Gpx}
 */
export function parseGPX(text) {
  if (typeof text !== 'string' || text.indexOf('<') === -1) throw new Error('Not a GPX/XML file');
  let points = collect(text, 'trkpt');
  if (points.length < 2) points = collect(text, 'rtept');
  if (points.length < 2) throw new Error('No track or route points found in this GPX file');
  return {
    name: trackName(text),
    points: points.map(({ lat, lon, ele }) => ({ lat, lon, ele })),
    waypoints: collect(text, 'wpt').filter(w => w.name).map(({ lat, lon, name }) => ({ lat, lon, name })),
  };
}
