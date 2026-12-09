# GPX Climb Analyzer

Đọc file GPX → tự động tìm & xếp hạng các đoạn dốc → xuất poster “đoạn gắt nhất” (PNG).
Read a GPX file → detect & rank climbs → export a climb poster.

Everything runs **in the browser** — no server, no build step, no upload. Works by double-clicking `index.html`, or hosted on GitHub Pages.

**Live site:** https://aihtn2708.github.io/gpx-climb-analyzer/ · [open with the sample course](https://aihtn2708.github.io/gpx-climb-analyzer/?sample)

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

[Features](#features) · [Run locally](#run-locally) · [Publish on GitHub Pages](#publish-on-github-pages) · [Architecture & data flow](#architecture--data-flow) · [Climb detection](#how-the-climb-detection-works) · [Project structure](#project-structure)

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

## Publish on GitHub Pages

This repo deploys with the workflow in `.github/workflows/pages.yml` on every push to `main`.
For a fork: **Settings → Pages → Build and deployment → Source: GitHub Actions**, then push — it goes live at `https://<user>.github.io/<repo>/`.

## Architecture & data flow

The app is a static site with three layers. **Data sources** go into a **pure analysis engine** (`src/core`, no DOM, also runs in Node). The engine's result is shown by **UI components** that share one small store and render the **visualizations and exports**.

```mermaid
flowchart TB
  subgraph SRC["① Data sources"]
    direction LR
    GPX["GPX file<br/>(upload / drag-drop)"]
    SAMPLE["samples/*.gpx<br/>(fetch)"]
    DEM[("Open-Meteo API<br/>Copernicus DEM 90 m")]
  end

  subgraph CORE["② src/core — analysis engine (pure JS, also runs in Node)"]
    direction LR
    PARSE["gpx.js<br/>parseGPX()"] -- "points · waypoints · name" --> ANALYZE["analyze.js<br/>analyze(gpx, options)"]
  end

  subgraph APP["③ src/main.js — app state"]
    direction LR
    SET["settings.js<br/>options form"]
    STORE{{"store<br/>analysis · segs · selected"}}
  end

  subgraph VIS["④ src/ui + src/poster — visualization & export"]
    direction LR
    SUM["Summary<br/>cards"]
    MAP["map-view.js<br/>Leaflet map"]
    CHART["profile-chart.js<br/>course profile"]
    TABLE["segment-table.js<br/>ranked table"]
    POSTER["poster/render.js<br/>poster canvas"]
  end

  TILES[("OpenTopoMap / OSM tiles")]
  CSV[/"CSV export"/]
  PNG[/"PNG poster"/]

  GPX & SAMPLE --> PARSE
  DEM -. "replace elevation (optional)" .-> ANALYZE
  SET -- options --> ANALYZE
  ANALYZE -- "Analysis object" --> STORE
  STORE --> SUM & MAP & CHART & TABLE & POSTER
  MAP & CHART & TABLE -. "select segment" .-> STORE
  TILES -.-> MAP
  TABLE --> CSV
  POSTER --> PNG
```

### Processing pipeline (GPX → segments)

Each step is one function in `src/core`. The counts on the right are from the Prenn 55K sample.

```mermaid
flowchart TD
  A["GPX text"] -->|"gpx.js · parseGPX"| B["Raw points {lat, lon, ele}<br/>+ named waypoints"]
  B -->|"profile.js · buildTrack<br/>haversine distance, drop duplicates"| C["Track with cumulative distance"]
  C -->|"profile.js · fillElevation + resample<br/>even 10 m grid"| D["Profile arrays<br/>lat · lon · ele · dist"]
  D -->|"profile.js · smooth<br/>60 m moving average"| E["eleSmooth"]
  E -->|"segments.js · turningPoints<br/>reversal ≥ 10 m"| F["Alternating lows / highs"]
  F -->|"rising legs"| G["Candidate climbs"]
  G -->|"segments.js · mergeLegs<br/>dip < 20% of smaller gain"| H["Merged climbs"]
  H -->|"segments.js · trimLeg<br/>cut flat lead-in / run-out (< 2%)"| I["Trimmed climbs"]
  I -->|"stats.js · segmentStats<br/>gain, avg grade, steepest 100 m / 500 m / 1 km,<br/>FIETS, category"| J["Segments"]
  J -->|"filter: gain ≥ 50 m, avg ≥ 3%<br/>segments.js · rankByFiets"| K["Ranked climbs"]
  E -->|"same steps on −elevation"| L["Ranked descents"]
  B -->|"waypoints.js · projectWaypoints<br/>snap to course (≤ 300 m)"| M["Checkpoints with km"]
  K & L & M --> N[["Analysis object"]]
```

| Stage | Prenn 55K sample |
|---|---|
| Raw track points / named waypoints | 18,101 / 6 |
| 10 m profile grid | 5,236 points (52.35 km) |
| Turning points → rising legs | 49 → 24 |
| Kept after min-gain / min-grade filter | **12 climbs**, 12 descents |
| Checkpoints snapped to the course | 6 (CP L1 … CP16) |

### Interaction flow (UI ↔ store)

Components never call each other directly. They write to the store (`ui/store.js`), and every component that listens to that key redraws.

```mermaid
sequenceDiagram
  actor U as User
  participant M as main.js
  participant C as core.analyze()
  participant S as store
  participant V as Map · Chart · Table
  participant P as PosterPanel

  U->>M: open GPX / Dùng file mẫu
  M->>C: parseGPX(text) → analyze(gpx, readOptions())
  C-->>M: Analysis {profile, climbs, descents, waypoints}
  M->>S: set({analysis, segs})
  S-->>V: 'segs' → render summary, map, chart, table
  M->>S: set({selected: top-ranked climb})
  S-->>V: 'selected' → highlight band / route / row
  S-->>P: 'selected' → defaultTexts() + renderPoster()
  U->>V: click a climb (map, chart or table)
  V->>S: set({selected: segment})
  U->>P: edit text · photo · size · language
  P->>P: renderPoster() (once per animation frame)
  U->>P: Tải PNG → canvas.toBlob()
```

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

Segments store **indices into the profile grid** (`i0`, `i1`) rather than copies of the data. The map, the charts and the poster all read the same `profile` arrays, so they always agree.

### Poster rendering (`src/poster/render.js`)

`renderPoster(canvas, analysis, segment, options)` draws on a 1000-unit grid (`u = width / 1000`), so every size from 1080 × 1080 to 1080 × 1920 uses the same layout. It paints these layers in order:

```mermaid
flowchart LR
  subgraph BG["Backdrop"]
    direction TB
    L1["1 Background<br/>photo · dim · gradient · grain"] --> L2["2 Frame lines"]
  end
  subgraph TOP["Text block"]
    direction TB
    L3["3 Header<br/>title · KM a–b · description"] --> L4["4 Stats<br/>length · gain · avg · steepest 100 m"] --> L5["5 Mini map<br/>course + segment"]
  end
  subgraph PROF["Profile"]
    direction TB
    L6["6 Grade bars + white line"] --> L7["7 Steepest-window bracket"] --> L8["8 Elevation + km labels"]
  end
  BG --> TOP --> PROF
```

The description text comes from `poster/texts.js`. It finds the last checkpoint before the segment and writes, for example, “Gần 1 km sau khi rời khỏi CP C2, cung đường đi lên 330 m chỉ trong 2.73 km.” The same text is also available in English.

## How the climb detection works

| Step | What | Setting |
|---|---|---|
| 1 | Haversine distance between points, resample on an even grid | `Bước lấy mẫu` (10 m) |
| 2 | Centered moving-average smoothing of elevation | `Làm mượt` (60 m) |
| 3 | Zig-zag turning points: a reversal counts only if it exceeds the tolerance | `Ngưỡng đảo chiều` (10 m) |
| 4 | Merge two climbs if the dip between them is < 20 % of the smaller gain | — |
| 5 | Trim: start/end where extra climbing stops averaging ≥ 2 % | — |
| 6 | Keep climbs with gain ≥ min and avg grade ≥ min | `Leo tối thiểu` (50 m), `Dốc TB tối thiểu` (3 %) |
| 7 | Rank by **FIETS** = gain² / (length × 10) — favours steep climbs | sortable in the table |

Grade colours: `<3%` grey · `3–6%` green · `6–9%` yellow · `9–12%` orange · `12–16%` red · `≥16%` dark red
(edit `GRADE_CLASSES` in `src/core/grades.js`).

Tips: for GPS-recorded tracks (watch data), raise smoothing to 100–200 m or use the DEM button. For a course file exported from a planner (Strava, Garmin, Komoot, ITRA…) the defaults are fine. To make a poster for an exact section, type **Từ km / Đến km** and click **Dùng đoạn tự chọn**.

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

Using the engine in your own code:

```js
import { parseGPX, analyze } from './src/core/index.js';
const result = analyze(parseGPX(gpxText), { minGain: 80 });
console.log(result.climbs);   // each: startKm, endKm, gainAbs, avgGrade, max100, max1k, fiets, rank…
```

## Licences

Code: MIT. Leaflet: BSD-2-Clause. Barlow Condensed: SIL Open Font License 1.1. Map data © OpenStreetMap contributors; OpenTopoMap CC-BY-SA; DEM © Copernicus via Open-Meteo (CC BY 4.0).
