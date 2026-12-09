# GPX Climb Analyzer

Đọc file GPX → tự động tìm & xếp hạng các đoạn dốc → xuất poster “đoạn gắt nhất” (PNG).
Read a GPX file → detect & rank climbs → export a climb poster.

Everything runs **in the browser**: no server-side processing, no build step, and your file is never uploaded. The analysis engine is dependency-free JavaScript that also runs in Node.

<p align="center"><img src="docs/poster-prenn-km19-22.jpg" width="480" alt="Poster generated for km 19–22 of the 55 km Prenn Trail Summit 2026"></p>

![app](docs/screenshot.png)

## Sample: 55 km Prenn Trail Summit 2026

`samples/55km-prenn-trail-summit-2026.gpx` is built in — click **Dùng file mẫu (Prenn 55K)**. Results with default settings:

| # (FIETS) | Km | Length | Gain | Avg | Steepest 100 m | Steepest 1 km |
|---|---|---|---|---|---|---|
| 1 | 2.66 → 5.78 | 3.12 km | +358 m | 11.5 % | 33 % | 14 % |
| 2 | **19.08 → 21.81** | 2.73 km | +330 m | 12.1 % | 23 % | **18 % from km 20.64** |
| 3 | 12.33 → 14.18 | 1.85 km | +263 m | 14.2 % | 27 % | 18 % |

Climb #2 is the “đoạn gắt nhất” from the race poster (km 19–22, starts ~1 km after CP C2, steepest 1 km ≈ 18 %). To reproduce the poster's exact range, type **Từ km 19.09 → Đến km 21.67**.

## Contents

[Features](#features) · [Run locally](#run-locally) · [Backend: analysis engine](#backend-analysis-engine) · [Algorithms](#algorithms-step-by-step) · [Options](#options) · [Data model](#data-model) · [Project structure](#project-structure)

## Features

- **GPX parsing**: tracks (`trkpt`) or routes (`rtept`), waypoints (`wpt`) used as checkpoints (CP C1, CP C2…)
- **Elevation**: from the GPX, or fetched from a DEM (Copernicus GLO-90 via the free [Open-Meteo Elevation API](https://open-meteo.com/en/docs/elevation-api)) when the file has none or the GPS altitude is noisy
- **Segmentation**: resample every 10 m → smooth → hysteresis (zig-zag) turning points → merge climbs split by small dips → trim flat lead-in/run-out
- **Per segment stats**: length, gain, avg grade, steepest 100 m / 500 m / 1 km (with position), FIETS difficulty index, Strava-style category (Cat 4 → HC)
- **Visuals**: interactive map (OpenTopoMap / OSM), grade-coloured elevation profile with hover, sortable table, CSV export
- **Poster**: like the example — title, km range, auto-generated description (“Gần 1 km sau khi rời khỏi CP C2…”), 4 stats, mini map, grade-coloured profile, steepest-window bracket. Custom background photo, VI/EN, 4 sizes (1620², 1080², 4:5, 9:16), editable texts, custom km range

## Run locally

Requires [Node.js](https://nodejs.org) 20+ (no `npm install` needed — there are no dependencies).

```bash
git clone https://github.com/aihtn2708/gpx-climb-analyzer
cd gpx-climb-analyzer
npm start            # → http://localhost:8000   (/?sample loads the Prenn course)
```

Any static server works too, e.g. `python -m http.server 8000`.
(The app uses ES modules, which browsers don't load from a double-clicked `file://` page.)

Map tiles and the DEM button need internet; everything else works offline (fonts and Leaflet are bundled).

### Command line

```bash
npm test                                   # unit + regression tests (node:test)
npm run climbs -- path/to/course.gpx       # print the climb table for any GPX
npm run climbs -- course.gpx --descents    # include descents
```

## Backend: analysis engine

All of the analysis is in `src/core`. It is plain JavaScript with **no dependencies and no DOM access**, so the same code runs in the browser and in Node (`npm test`, `npm run climbs`). The UI calls exactly two functions: `parseGPX()` and `analyze()`.

<p align="center"><a href="diagrams/backend-analysis-engine.md"><img src="diagrams/backend-analysis-engine.svg" width="620" alt="Backend analysis engine: GPX text → profile → segments → Analysis object"></a></p>

### Modules

```mermaid
flowchart LR
  subgraph IN["Input"]
    GPXT[/"GPX text"/]
    DEMAPI[("Open-Meteo<br/>elevation API")]
  end
  subgraph CORE["src/core"]
    direction LR
    gpx["gpx.js<br/>parseGPX"]
    dem["dem.js<br/>fetchDemElevation"]
    analyze["analyze.js<br/>analyze · DEFAULT_OPTIONS"]
    profile["profile.js<br/>buildTrack · resample · smooth"]
    segments["segments.js<br/>turningPoints · mergeLegs · trimLeg"]
    stats["stats.js<br/>segmentStats · steepestWindow · FIETS"]
    waypoints["waypoints.js<br/>projectWaypoints"]
    grades["grades.js<br/>gradeClass · gradeBins"]
    geo["geo.js<br/>haversine"]
  end
  OUT[["Analysis object"]]

  GPXT --> gpx --> analyze
  DEMAPI -.-> dem -. "points with DEM elevation" .-> analyze
  analyze --> profile & segments & waypoints
  dem --> profile
  segments --> stats
  profile --> geo
  waypoints --> geo
  analyze --> OUT
```

| Module | Responsibility | Main exports |
|---|---|---|
| `gpx.js` | Regex-based GPX parser: tracks, falling back to routes; named waypoints; track name. Handles namespaces, CDATA, entities and any attribute order. | `parseGPX` |
| `geo.js` | Great-circle distance | `haversine` |
| `profile.js` | Raw points → even-grid, smoothed elevation profile | `buildProfile`, `buildTrack`, `fillElevation`, `resample`, `smooth`, `indexAtKm` |
| `segments.js` | Climb and descent detection | `detectSegments`, `turningPoints`, `mergeLegs`, `trimLeg`, `rankByFiets` |
| `stats.js` | Numbers for any stretch of the profile | `segmentStats`, `steepestWindow`, `segmentForRange`, `fietsIndex`, `climbCategory` |
| `waypoints.js` | Snap checkpoints onto the course → km position | `projectWaypoints` |
| `grades.js` | Grade colour classes; split a stretch into same-colour bins (a helper for consumers such as charts, not part of `analyze()`) | `GRADE_CLASSES`, `gradeClass`, `gradeBins` |
| `dem.js` | Replace elevation with Copernicus GLO-90 DEM (batches of 100 points, retries on HTTP 429) | `fetchDemElevation` |
| `analyze.js` | Runs the pipeline and assembles the result | `analyze`, `DEFAULT_OPTIONS` |

### Pipeline: GPX → ranked segments

```mermaid
flowchart TD
  A["GPX text"] -->|"parseGPX"| B["Raw points {lat, lon, ele}<br/>+ named waypoints"]
  B -->|"buildTrack<br/>haversine distance, drop duplicates"| C["Track with cumulative distance"]
  C -->|"fillElevation + resample<br/>even 10 m grid"| D["Profile arrays<br/>lat · lon · ele · dist"]
  D -->|"smooth<br/>60 m moving average"| E["eleSmooth"]
  E -->|"turningPoints<br/>reversal ≥ 10 m"| F["Alternating lows / highs"]
  F -->|"rising legs"| G["Candidate climbs"]
  G -->|"mergeLegs<br/>dip < 20% of smaller gain"| H["Merged climbs"]
  H -->|"trimLeg<br/>cut flat lead-in / run-out (< 2%)"| I["Trimmed climbs"]
  I -->|"segmentStats<br/>gain, avg grade, steepest 100 m / 500 m / 1 km,<br/>FIETS, category"| J["Segments"]
  J -->|"filter: gain ≥ 50 m, avg ≥ 3%<br/>rankByFiets"| K["Ranked climbs"]
  E -->|"same steps on −elevation"| L["Ranked descents"]
  B -->|"projectWaypoints<br/>snap to course (≤ 300 m)"| M["Checkpoints with km"]
  K & L & M --> N[["Analysis object"]]
```

What each stage produces for the Prenn 55K sample:

| Stage | Prenn 55K |
|---|---|
| Raw track points / named waypoints | 18,101 / 6 |
| 10 m profile grid | 5,236 points (52.35 km) |
| Turning points → rising legs | 49 → 24 |
| Kept after min-gain / min-grade filter | **12 climbs**, 12 descents |
| Checkpoints snapped to the course | 6 (CP L1 … CP16) |
| Time (Node 22) | parse ≈ 60 ms, analyze ≈ 6 ms |

### Algorithms, step by step

**1. Distance and resampling** (`profile.js`). The distance between consecutive points uses the haversine formula with R = 6,371,008.8 m. Points closer than 1 cm are treated as duplicates and dropped. Missing elevations are filled by linear interpolation along distance. The track is then resampled onto an even grid every `step` metres (10 m by default). From then on, every algorithm works with **array indices**, where index *i* means *i × step* metres from the start.

**2. Smoothing** (`smooth`). Elevation gets a centred moving average over `smoothM` metres (60 m by default). A prefix sum makes it O(n) whatever the window size. It removes GPS jitter that would otherwise create false 30–40% spikes over short distances.

**3. Turning points** (`turningPoints`). This is a zig-zag filter with hysteresis. A high only counts as a turning point once the profile has dropped at least `tol` metres (10 m) below it, and the same in reverse for lows. Small bumps therefore never split the course. The output is an alternating list of lows and highs, and every low→high pair is a candidate climb.

**4. Merging** (`mergeLegs`). Two neighbouring climbs A and B are joined into one when all of these hold:
- B's low point is higher than A's low point, and B's top is higher than A's top (the trail keeps rising overall);
- the dip between them is at most `max(tol, mergeRatio × min(gainA, gainB))`, i.e. 20% of the smaller climb;
- the gap between them is at most `½ × min(lengthA, lengthB) + 300 m`.

This repeats until nothing more merges.

**5. Trimming** (`trimLeg`). The goal is to cut flat walking at either end of a climb. Let *c* be `tailGrade` (2%) in metres per grid step, and *s(i)* the smoothed elevation:
- **end** = the index that maximises *s(i) − c·i*. Past this point the trail never averages ≥ 2% again.
- **start** = the index that minimises *s(i) − c·i*. Before this point the lead-in never averaged ≥ 2%.

Because this looks at the whole tail rather than a fixed window, it is robust to GPS noise. On the Prenn course it moves the km 19–22 climb's start from CP C2 (km 18.19) to km 19.08, which matches the race poster's 19.09.

**6. Statistics** (`segmentStats`), for any index range [i0, i1]:

| Field | Definition |
|---|---|
| `lengthKm` | (dist[i1] − dist[i0]) / 1000 |
| `net`, `gainAbs` | e[i1] − e[i0], and its absolute value |
| `gain`, `loss` | sum of positive / negative steps inside the range |
| `avgGrade` | net / length × 100 (signed, %) |
| `max100`, `max500`, `max1k` | steepest sliding window of that length, O(n): max of e[i+w] − e[i], plus where it starts |
| `fiets` | gain² / (length_m × 10), the FIETS index, which rewards steepness over sheer length |
| `catScore`, `category` | length_m × avg %, mapped to Cat 4 (≥ 8,000), Cat 3 (16k), Cat 2 (32k), Cat 1 (64k), HC (80k) |

**7. Filter and rank** (`detectSegments`, `rankByFiets`). Segments with gain below `minGain` or an average below `minGrade` are dropped. The rest are numbered 1…n by descending FIETS. Descents use the same code on the negated profile.

**8. Checkpoints** (`projectWaypoints`). Each named waypoint is snapped to the nearest profile point: first a coarse pass, then a refine pass around the best match. Waypoints more than 300 m off the course, such as a `0,0` placeholder, are discarded. The result is `{name, km, offTrackM}`, which the poster uses for text like "Gần 1 km sau khi rời khỏi CP C2…".

**9. Grade bins** (`gradeBins`). These are used for colouring. The stretch is cut into bins of a fixed length, each bin is classified by grade (`<3 · 3–6 · 6–9 · 9–12 · 12–16 · ≥16 %`), and adjacent bins of the same class are merged. The palette is in `GRADE_CLASSES` in `src/core/grades.js`.

### Options

`analyze(gpx, options)` accepts any subset of `DEFAULT_OPTIONS`:

| Option | Default | Effect | Raise it when… |
|---|---|---|---|
| `step` | 10 m | grid spacing | very long courses (speed) |
| `smoothM` | 60 m | smoothing window | GPS-recorded watch tracks (try 100–200) |
| `tol` | 10 m | min reversal for a turning point | rolling terrain splits climbs too much |
| `minGain` | 50 m | min elevation change to keep | you only want big climbs |
| `minGrade` | 3 % | min average grade to keep | long false-flats show up |
| `mergeRatio` | 0.2 | max dip (as a share of the smaller gain) to merge | climbs with short descents get split |
| `tailGrade` | 2 % | trim threshold for flat ends | climbs include too much approach |
| `trimM` | 2 m | elevation ignored at each end before trimming | — |

### Data model

```mermaid
classDiagram
  class Analysis {
    name: string
    totalKm, ascent, descent, minEle, maxEle
    hasElevation: boolean
    profile: Profile
    climbs: Segment[]
    descents: Segment[]
    waypoints: Checkpoint[]
    options
  }
  class Profile {
    lat, lon, ele, eleSmooth, dist: Float64Array
    step: number, metres
    total: number, metres
  }
  class Segment {
    type: climb | descent
    rank: number
    i0, i1: grid indices
    startKm, endKm, lengthKm
    startEle, endEle, gainAbs, avgGrade
    max100, max500, max1k: Window
    fiets, category
  }
  class Window {
    lengthM, grade
    startKm, endKm, i0, i1
  }
  class Checkpoint {
    name, km, offTrackM
  }
  Analysis --> Profile
  Analysis --> "*" Segment
  Analysis --> "*" Checkpoint
  Segment --> Window
```

Segments store **indices into the profile arrays** (`i0`, `i1`) rather than copies of the data. Anything that consumes a segment (map, chart, poster, CSV) reads the same `profile`, so they always agree. The arrays are `Float64Array`, which keeps memory flat: about 200 KB for a 50 km course.

### Using the engine directly

```js
import { parseGPX, analyze, segmentForRange, steepestWindow } from './src/core/index.js';

const result = analyze(parseGPX(gpxText), { smoothM: 120, minGain: 80 });

const hardest = result.climbs.find(c => c.rank === 1);
console.log(hardest.startKm, hardest.endKm, hardest.gainAbs, hardest.avgGrade, hardest.max1k);

// stats for any km range, e.g. the race poster's 19.09 → 21.67
const custom = segmentForRange(result.profile, 19.09, 21.67);

// steepest 2 km inside it
const { profile } = result;
steepestWindow(profile, profile.eleSmooth, custom.i0, custom.i1, 2000, 1);
```

Tests in `tests/` cover the parser, each algorithm on synthetic profiles, and a regression check on the Prenn course: the km 19–22 climb must stay within tolerance of the race poster's numbers.

## Project structure

```
index.html                 page markup
css/style.css              styles + bundled font faces
src/
  main.js                  entry point: wires the engine to the UI
  core/                    analysis engine — pure functions, no DOM, runs in Node too
    gpx.js                 GPX parser (tracks, routes, waypoints)
    geo.js                 haversine distance
    profile.js             distance, resampling, elevation smoothing
    segments.js            turning points, merging, trimming → climbs/descents
    stats.js               per-segment stats, steepest windows, FIETS, category
    grades.js              grade colour classes + binning
    waypoints.js           snap checkpoints onto the course
    dem.js                 Open-Meteo DEM elevation
    analyze.js             top-level analyze() + DEFAULT_OPTIONS
    index.js               public API
  poster/
    render.js              poster renderer (Canvas 2D), one function per layer
    texts.js               VI/EN wording + auto-generated title/description
    canvas.js              font, wrapping, grain helpers
  ui/                      components: map-view, profile-chart, segment-table,
                           poster-panel, summary, settings, store, dom, format
samples/                   55 km Prenn Trail Summit 2026 GPX
tests/                     node:test suites (parser, engine, Prenn regression)
scripts/                   serve.js (local server), climbs.js (CLI)
vendor/leaflet/            Leaflet 1.9.4 (BSD-2)
fonts/                     Barlow Condensed (SIL OFL 1.1) with Vietnamese subset
```

Grade colours used across the app: `<3%` grey · `3–6%` green · `6–9%` yellow · `9–12%` orange · `12–16%` red · `≥16%` dark red.

## Licences

Code: MIT. Leaflet: BSD-2-Clause. Barlow Condensed: SIL Open Font License 1.1. Map data © OpenStreetMap contributors; OpenTopoMap CC-BY-SA; DEM © Copernicus via Open-Meteo (CC BY 4.0).
