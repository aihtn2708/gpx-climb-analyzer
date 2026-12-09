/*
 * GPX Climb Analyzer — analysis engine
 * Pure JavaScript, no dependencies. Works in the browser (window.GCA)
 * and in Node.js (module.exports) so it can be unit tested.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GCA = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EARTH_R = 6371008.8; // metres

  // ---------------------------------------------------------------- utils
  function toRad(d) { return (d * Math.PI) / 180; }

  function haversine(lat1, lon1, lat2, lon2) {
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function decodeXml(s) {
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

  function attr(attrs, name) {
    const m = attrs.match(new RegExp('\\b' + name + '\\s*=\\s*["\']([^"\']+)["\']'));
    return m ? parseFloat(m[1]) : NaN;
  }

  function tag(body, name) {
    if (!body) return null;
    const m = body.match(new RegExp('<(?:\\w+:)?' + name + '\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?' + name + '\\s*>'));
    return m ? decodeXml(m[1]) : null;
  }

  // ------------------------------------------------------------ GPX parse
  /**
   * Parse GPX text. Returns { name, points:[{lat,lon,ele}], waypoints:[{lat,lon,name}] }.
   * Uses track points (trkpt); falls back to route points (rtept).
   */
  function parseGPX(text) {
    if (typeof text !== 'string' || text.indexOf('<') === -1) throw new Error('Not a GPX/XML file');

    function collect(tagName) {
      const out = [];
      const re = new RegExp('<' + tagName + '\\b([^>]*?)(?:/>|>([\\s\\S]*?)</' + tagName + '\\s*>)', 'g');
      let m;
      while ((m = re.exec(text))) {
        const lat = attr(m[1], 'lat');
        const lon = attr(m[1], 'lon');
        if (!isFinite(lat) || !isFinite(lon)) continue;
        const eleStr = tag(m[2], 'ele');
        const ele = eleStr !== null && eleStr !== '' && isFinite(parseFloat(eleStr)) ? parseFloat(eleStr) : null;
        out.push({ lat, lon, ele, name: tag(m[2], 'name') || '' });
      }
      return out;
    }

    let points = collect('trkpt');
    if (points.length < 2) points = collect('rtept');
    if (points.length < 2) throw new Error('No track or route points found in this GPX file');

    const waypoints = collect('wpt').filter(w => w.name);

    // Track name: prefer <trk><name>, then <metadata><name>, then first <name>
    let name = '';
    const trk = text.match(/<trk\b[^>]*>([\s\S]*?)<trkseg/);
    if (trk) name = tag(trk[1], 'name') || '';
    if (!name) {
      const md = text.match(/<metadata\b[^>]*>([\s\S]*?)<\/metadata>/);
      if (md) name = tag(md[1], 'name') || '';
    }
    if (!name) {
      const rte = text.match(/<rte\b[^>]*>([\s\S]*?)<rtept/);
      if (rte) name = tag(rte[1], 'name') || '';
    }

    return {
      name,
      points: points.map(p => ({ lat: p.lat, lon: p.lon, ele: p.ele })),
      waypoints: waypoints.map(w => ({ lat: w.lat, lon: w.lon, name: w.name })),
    };
  }

  // ------------------------------------------------------- track building
  /** Cumulative distance along raw points; drops zero-length duplicates. */
  function buildTrack(points) {
    const pts = [];
    let d = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (pts.length) {
        const q = pts[pts.length - 1];
        const step = haversine(q.lat, q.lon, p.lat, p.lon);
        if (step < 0.01) { if (q.ele === null && p.ele !== null) q.ele = p.ele; continue; }
        d += step;
      }
      pts.push({ lat: p.lat, lon: p.lon, ele: p.ele, d });
    }
    return pts;
  }

  /** Fill missing elevations by linear interpolation along distance. */
  function fillElevation(pts) {
    const known = pts.filter(p => p.ele !== null && isFinite(p.ele));
    if (known.length === 0) return false;
    let k = 0;
    for (const p of pts) {
      if (p.ele !== null && isFinite(p.ele)) continue;
      while (k < known.length - 1 && known[k + 1].d < p.d) k++;
      const a = known[k], b = known[Math.min(k + 1, known.length - 1)];
      if (p.d <= a.d || a === b) p.ele = a.ele;
      else if (p.d >= b.d) p.ele = b.ele;
      else p.ele = a.ele + (b.ele - a.ele) * (p.d - a.d) / (b.d - a.d);
    }
    return true;
  }

  /** Resample the track onto an even distance grid (step metres). */
  function resample(pts, step) {
    const total = pts[pts.length - 1].d;
    const n = Math.max(2, Math.floor(total / step) + 1);
    const lat = new Float64Array(n), lon = new Float64Array(n), ele = new Float64Array(n), dist = new Float64Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = Math.min(i * step, total);
      while (j < pts.length - 2 && pts[j + 1].d < s) j++;
      const a = pts[j], b = pts[j + 1];
      const t = b.d > a.d ? Math.min(1, Math.max(0, (s - a.d) / (b.d - a.d))) : 0;
      lat[i] = a.lat + (b.lat - a.lat) * t;
      lon[i] = a.lon + (b.lon - a.lon) * t;
      ele[i] = a.ele + (b.ele - a.ele) * t;
      dist[i] = s;
    }
    return { lat, lon, ele, dist, step, total };
  }

  /** Centered moving average (window in metres) using prefix sums. */
  function smooth(arr, windowM, step) {
    const half = Math.max(0, Math.round(windowM / step / 2));
    if (half === 0) return Float64Array.from(arr);
    const n = arr.length, pre = new Float64Array(n + 1), out = new Float64Array(n);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + arr[i];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - half), b = Math.min(n - 1, i + half);
      out[i] = (pre[b + 1] - pre[a]) / (b - a + 1);
    }
    return out;
  }

  // ------------------------------------------------------ climb detection
  /**
   * Zig-zag (hysteresis) turning points: a reversal must exceed `tol` metres.
   * Returns alternating indices of lows/highs.
   */
  function turningPoints(e, tol) {
    const n = e.length;
    const tp = [0];
    let mn = 0, mx = 0, dir = 0, ext = 0;
    for (let i = 1; i < n; i++) {
      if (dir === 0) {
        if (e[i] > e[mx]) mx = i;
        if (e[i] < e[mn]) mn = i;
        if (e[mx] - e[mn] >= tol) {
          if (mn < mx) { if (mn !== 0) tp.push(mn); dir = 1; ext = mx; }
          else { if (mx !== 0) tp.push(mx); dir = -1; ext = mn; }
        }
      } else if (dir === 1) {
        if (e[i] >= e[ext]) ext = i;
        else if (e[ext] - e[i] >= tol) { tp.push(ext); dir = -1; ext = i; }
      } else {
        if (e[i] <= e[ext]) ext = i;
        else if (e[i] - e[ext] >= tol) { tp.push(ext); dir = 1; ext = i; }
      }
    }
    if (dir !== 0 && tp[tp.length - 1] !== ext) tp.push(ext);
    if (tp[tp.length - 1] !== n - 1) tp.push(n - 1);
    // Ensure strict alternation of direction
    const clean = [tp[0]];
    for (let k = 1; k < tp.length; k++) {
      if (clean.length >= 2) {
        const prev = clean[clean.length - 1], pp = clean[clean.length - 2];
        const d1 = Math.sign(e[prev] - e[pp]), d2 = Math.sign(e[tp[k]] - e[prev]);
        if (d1 === d2 || d2 === 0) { clean[clean.length - 1] = tp[k]; continue; }
      }
      clean.push(tp[k]);
    }
    return clean;
  }

  /**
   * Detect climbs (sign=+1) or descents (sign=-1).
   * opts: { tol, minGain, minGrade, mergeRatio }
   */
  function detectSegments(prof, e, sign, opts) {
    const step = prof.step;
    const s = sign > 0 ? e : e.map(v => -v);
    const tp = turningPoints(s, opts.tol);

    // legs going "up" in the signed profile
    let legs = [];
    for (let k = 0; k < tp.length - 1; k++) {
      const a = tp[k], b = tp[k + 1];
      if (s[b] > s[a]) legs.push({ i0: a, i1: b });
    }

    // Merge legs separated by a small dip (relative to the gains around it)
    let merged = true;
    while (merged && legs.length > 1) {
      merged = false;
      const out = [legs[0]];
      for (let k = 1; k < legs.length; k++) {
        const A = out[out.length - 1], B = legs[k];
        const gainA = s[A.i1] - s[A.i0], gainB = s[B.i1] - s[B.i0];
        const dip = s[A.i1] - s[B.i0];
        const gapM = (B.i0 - A.i1) * step;
        const lenA = (A.i1 - A.i0) * step, lenB = (B.i1 - B.i0) * step;
        const okDip = dip <= Math.max(opts.tol, opts.mergeRatio * Math.min(gainA, gainB));
        const okGap = gapM <= 0.5 * Math.min(lenA, lenB) + 300;
        if (s[B.i1] > s[A.i1] && s[B.i0] > s[A.i0] && okDip && okGap) {
          out[out.length - 1] = { i0: A.i0, i1: B.i1 };
          merged = true;
        } else out.push(B);
      }
      legs = out;
    }

    // Trim flat lead-in / run-out: start where the profile first rises
    // `trimM` above the low point, end where it first gets within `trimM` of the top.
    const trimM = opts.trimM;
    for (const L of legs) {
      const lo = s[L.i0], hi = s[L.i1];
      let a = L.i0;
      while (a < L.i1 && s[a + 1] <= lo + trimM) a++;
      let b = L.i1;
      while (b > a && s[b - 1] >= hi - trimM) b--;
      // then drop near-flat tails: the end is where any further climbing averages
      // less than `tailGrade` (argmax of e - c*d); the start is argmin of e - c*d, i.e.
      // any lead-in before it climbs less than `tailGrade` on average.
      // Robust to GPS noise because it looks at the whole tail, not a fixed window.
      const c = opts.tailGrade / 100 * step;
      let bestB = b, bestBv = -Infinity, bestA = a, bestAv = Infinity;
      for (let i = a; i <= b; i++) {
        const vb = s[i] - c * i; if (vb > bestBv) { bestBv = vb; bestB = i; }
        const va = s[i] - c * i; if (va < bestAv) { bestAv = va; bestA = i; }
      }
      if (bestB > bestA) { a = bestA; b = bestB; }
      if (b > a) { L.i0 = a; L.i1 = b; }
    }

    const segs = [];
    for (const L of legs) {
      const st = segmentStats(prof, e, L.i0, L.i1);
      if (st.gainAbs >= opts.minGain && Math.abs(st.avgGrade) >= opts.minGrade) {
        st.type = sign > 0 ? 'climb' : 'descent';
        segs.push(st);
      }
    }
    return segs;
  }

  /** Steepest sliding window of `win` metres inside [i0,i1] for direction sign. */
  function steepestWindow(prof, e, i0, i1, win, sign) {
    const w = Math.round(win / prof.step);
    if (i1 - i0 < w || w < 1) return null;
    let best = -Infinity, bi = i0;
    for (let i = i0; i + w <= i1; i++) {
      const g = sign * (e[i + w] - e[i]);
      if (g > best) { best = g; bi = i; }
    }
    return {
      lengthM: w * prof.step,
      grade: sign * best / (w * prof.step) * 100,
      startKm: prof.dist[bi] / 1000,
      endKm: prof.dist[bi + w] / 1000,
      i0: bi, i1: bi + w,
    };
  }

  function segmentStats(prof, e, i0, i1) {
    const lengthM = prof.dist[i1] - prof.dist[i0];
    let up = 0, down = 0, maxE = -Infinity, minE = Infinity;
    for (let i = i0; i <= i1; i++) {
      if (i > i0) { const d = e[i] - e[i - 1]; if (d > 0) up += d; else down -= d; }
      if (e[i] > maxE) maxE = e[i];
      if (e[i] < minE) minE = e[i];
    }
    const net = e[i1] - e[i0];
    const sign = net >= 0 ? 1 : -1;
    const gainAbs = Math.abs(net);
    const avgGrade = net / lengthM * 100;
    const s100 = steepestWindow(prof, e, i0, i1, 100, sign);
    const s500 = steepestWindow(prof, e, i0, i1, 500, sign);
    const s1k = steepestWindow(prof, e, i0, i1, 1000, sign);
    // FIETS index (Dutch cycling magazine): H^2 / (D*10), D in metres
    const fiets = gainAbs * gainAbs / (lengthM * 10);
    // Strava-style climb category: distance(m) * grade(%)
    const catScore = lengthM * Math.abs(avgGrade);
    return {
      i0, i1,
      startKm: prof.dist[i0] / 1000,
      endKm: prof.dist[i1] / 1000,
      lengthKm: lengthM / 1000,
      startEle: e[i0], endEle: e[i1], minEle: minE, maxEle: maxE,
      gain: up, loss: down, net, gainAbs,
      avgGrade,
      max100: s100, max500: s500, max1k: s1k,
      fiets,
      catScore,
      category: climbCategory(catScore),
    };
  }

  function climbCategory(score) {
    if (score >= 80000) return 'HC';
    if (score >= 64000) return 'Cat 1';
    if (score >= 32000) return 'Cat 2';
    if (score >= 16000) return 'Cat 3';
    if (score >= 8000) return 'Cat 4';
    return '—';
  }

  // ------------------------------------------------------ grade bins
  const DEFAULT_CLASSES = [
    { max: 3, color: '#3a3a3a', label: '< 3%' },
    { max: 6, color: '#2fbf3a', label: '3–6%' },
    { max: 9, color: '#ffd21a', label: '6–9%' },
    { max: 12, color: '#ff8a12', label: '9–12%' },
    { max: 16, color: '#ff2a2a', label: '12–16%' },
    { max: Infinity, color: '#b5002a', label: '≥ 16%' },
  ];

  function gradeClass(grade, classes) {
    classes = classes || DEFAULT_CLASSES;
    const g = Math.abs(grade);
    for (let k = 0; k < classes.length; k++) if (g < classes[k].max) return k;
    return classes.length - 1;
  }

  /**
   * Split [i0,i1] into bins of ~binM metres, compute grade, then merge
   * neighbouring bins with the same colour class.
   */
  function gradeBins(prof, e, i0, i1, binM, classes) {
    const w = Math.max(1, Math.round(binM / prof.step));
    const bins = [];
    for (let a = i0; a < i1; a += w) {
      const b = Math.min(i1, a + w);
      if (b <= a) break;
      const len = prof.dist[b] - prof.dist[a];
      const grade = (e[b] - e[a]) / len * 100;
      bins.push({ i0: a, i1: b, grade, cls: gradeClass(grade, classes) });
    }
    const merged = [];
    for (const bn of bins) {
      const last = merged[merged.length - 1];
      if (last && last.cls === bn.cls) {
        last.i1 = bn.i1;
        last.grade = (e[last.i1] - e[last.i0]) / (prof.dist[last.i1] - prof.dist[last.i0]) * 100;
      } else merged.push(Object.assign({}, bn));
    }
    return merged;
  }

  // -------------------------------------------------------------- main
  const DEFAULT_OPTS = {
    step: 10,          // resample grid (m)
    smoothM: 60,       // elevation smoothing window (m)
    tol: 10,           // hysteresis tolerance (m)
    minGain: 50,       // min elevation change for a climb (m)
    minGrade: 3,       // min average grade (%)
    mergeRatio: 0.2,   // merge climbs separated by a dip < 20% of the smaller gain
    tailGrade: 2,      // trim run-in / run-out flatter than 2% (per 100 m)
    trimM: 2,          // trim flat ends: ignore the first/last 2 m of elevation change
  };

  /** Snap waypoints onto the track and return their distance along it. */
  function projectWaypoints(prof, waypoints) {
    const out = [];
    for (const w of waypoints || []) {
      let best = Infinity, bi = 0;
      const stride = Math.max(1, Math.floor(prof.lat.length / 4000));
      for (let i = 0; i < prof.lat.length; i += stride) {
        const d = haversine(w.lat, w.lon, prof.lat[i], prof.lon[i]);
        if (d < best) { best = d; bi = i; }
      }
      // refine around the coarse best
      for (let i = Math.max(0, bi - stride); i < Math.min(prof.lat.length, bi + stride + 1); i++) {
        const d = haversine(w.lat, w.lon, prof.lat[i], prof.lon[i]);
        if (d < best) { best = d; bi = i; }
      }
      if (best < 300) out.push({ name: w.name, km: prof.dist[bi] / 1000, offTrackM: best });
    }
    return out.sort((a, b) => a.km - b.km);
  }

  /**
   * Full analysis.
   * @param {{points:Array, waypoints?:Array, name?:string}} gpx
   * @param {object} options
   */
  function analyze(gpx, options) {
    const opts = Object.assign({}, DEFAULT_OPTS, options || {});
    const pts = buildTrack(gpx.points);
    if (pts.length < 2) throw new Error('Track is too short');
    const hasEle = fillElevation(pts);
    if (!hasEle) pts.forEach(p => { p.ele = 0; });

    const prof = resample(pts, opts.step);
    const e = smooth(prof.ele, opts.smoothM, opts.step);
    prof.eleSmooth = e;

    // total ascent / descent on smoothed profile
    let asc = 0, desc = 0;
    for (let i = 1; i < e.length; i++) { const d = e[i] - e[i - 1]; if (d > 0) asc += d; else desc -= d; }
    let maxE = -Infinity, minE = Infinity;
    for (const v of e) { if (v > maxE) maxE = v; if (v < minE) minE = v; }

    const climbs = hasEle ? detectSegments(prof, e, 1, opts) : [];
    const descents = hasEle ? detectSegments(prof, e, -1, opts) : [];

    // rank climbs by FIETS
    const ranked = climbs.slice().sort((a, b) => b.fiets - a.fiets);
    ranked.forEach((c, k) => { c.rank = k + 1; });
    const rankedD = descents.slice().sort((a, b) => b.fiets - a.fiets);
    rankedD.forEach((c, k) => { c.rank = k + 1; });

    return {
      name: gpx.name || '',
      hasElevation: hasEle,
      profile: prof,
      totalKm: prof.total / 1000,
      ascent: asc,
      descent: desc,
      maxEle: maxE,
      minEle: minE,
      climbs,
      descents,
      waypoints: projectWaypoints(prof, gpx.waypoints),
      options: opts,
    };
  }

  // ----------------------------------------------- online DEM elevation
  /**
   * Replace/fill elevations from Open-Meteo's free elevation API
   * (Copernicus GLO-90 DEM, ~90 m). Samples every `sampleM` metres
   * (max 100 coordinates per request) and returns a new points array.
   */
  async function fetchDemElevation(points, sampleM, onProgress) {
    sampleM = sampleM || 50;
    const pts = buildTrack(points.map(p => ({ lat: p.lat, lon: p.lon, ele: null })));
    const prof = resample(pts.map(p => Object.assign({}, p, { ele: 0 })), sampleM);
    const n = prof.lat.length;
    const ele = new Float64Array(n);
    const BATCH = 100;
    for (let k = 0; k < n; k += BATCH) {
      const la = [], lo = [];
      for (let i = k; i < Math.min(n, k + BATCH); i++) { la.push(prof.lat[i].toFixed(6)); lo.push(prof.lon[i].toFixed(6)); }
      const url = 'https://api.open-meteo.com/v1/elevation?latitude=' + la.join(',') + '&longitude=' + lo.join(',');
      let res, tries = 0;
      while (true) {
        res = await fetch(url);
        if (res.status === 429 && tries++ < 4) { await new Promise(r => setTimeout(r, 1500 * tries)); continue; }
        break;
      }
      if (!res.ok) throw new Error('Elevation API error ' + res.status);
      const js = await res.json();
      js.elevation.forEach((v, j) => { ele[k + j] = v; });
      if (onProgress) onProgress(Math.min(1, (k + BATCH) / n));
    }
    const out = [];
    for (let i = 0; i < n; i++) out.push({ lat: prof.lat[i], lon: prof.lon[i], ele: ele[i] });
    return out;
  }

  return {
    parseGPX, analyze, buildTrack, resample, smooth, turningPoints,
    segmentStats, steepestWindow, gradeBins, gradeClass, climbCategory,
    fetchDemElevation, haversine,
    DEFAULT_OPTS, DEFAULT_CLASSES,
  };
});
