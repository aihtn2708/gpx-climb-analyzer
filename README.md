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
