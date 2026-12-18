# GPX Climb Analyzer

Đọc file GPX → tự động tìm & xếp hạng các đoạn dốc → xuất poster “đoạn gắt nhất” (PNG).
Read a GPX file → detect & rank climbs → export a climb poster.

Everything runs **in the browser**: no server-side processing, no build step, and your file is never uploaded. The analysis engine is dependency-free JavaScript that also runs in Node.

<p align="center"><img src="docs/poster-prenn-km19-22.jpg" width="480" alt="Poster generated for km 19–22 of the 55 km Prenn Trail Summit 2026"></p>

![app](docs/screenshot.png)

## Sample: 55 km Prenn Trail Summit 2026

`samples/55km-prenn-trail-summit-2026.gpx` is built in - click **Dùng file mẫu (Prenn 55K)**. Results with default settings:

| # (FIETS) | Km | Length | Gain | Avg | Steepest 100 m | Steepest 1 km |
|---|---|---|---|---|---|---|
| 1 | 2.66 → 5.78 | 3.12 km | +358 m | 11.5 % | 33 % | 14 % |
| 2 | **19.08 → 21.81** | 2.73 km | +330 m | 12.1 % | 23 % | **18 % from km 20.64** |
| 3 | 12.33 → 14.18 | 1.85 km | +263 m | 14.2 % | 27 % | 18 % |

Climb #2 is the “đoạn gắt nhất” from the race poster (km 19–22, starts ~1 km after CP C2, steepest 1 km ≈ 18 %). To reproduce the poster's exact range, type **Từ km 19.09 → Đến km 21.67**.

## Contents

[Features](#features) · [Run locally](#run-locally) · [Backend: analysis engine](#backend-analysis-engine) · [Algorithms](#algorithms-step-by-step) · [Options](#options) · [Race strategy](#race-strategy-sub-target) · [Data model](#data-model) · [Project structure](#project-structure)

## Features

- **GPX parsing**: tracks (`trkpt`) or routes (`rtept`), waypoints (`wpt`) used as checkpoints (CP C1, CP C2…)
- **Elevation**: from the GPX, or fetched from a DEM (Copernicus GLO-90 via the free [Open-Meteo Elevation API](https://open-meteo.com/en/docs/elevation-api)) when the file has none or the GPS altitude is noisy
- **Segmentation**: resample every 10 m → smooth → hysteresis (zig-zag) turning points → merge climbs split by small dips → trim flat lead-in/run-out
- **Per segment stats**: length, gain, avg grade, steepest 100 m / 500 m / 1 km (with position), FIETS difficulty index, Strava-style category (Cat 4 → HC)
- **Visuals**: interactive map (OpenTopoMap / OSM), grade-coloured elevation profile with hover, sortable table, CSV export
- **Race strategy (SUB target)**: enter a finish target such as `sub 9:00` and get a grade-adjusted plan. It includes arrival times at every aid station (with cut-off margins), time and climb rate for every climb, run/hike guidance, per-km splits, fluid and carbs to carry, and prioritised advice. Print a **pocket race card** to carry with your bib (A6, A7, or front and back on A4 to cut and fold), or export the full plan as a **PDF report**, a **GPX for your watch** (aid stations named with planned arrival times), Markdown, JSON or CSV, or print a pace band
- **Poster**: like the example - title, km range, auto-generated description (“Gần 1 km sau khi rời khỏi CP C2…”), 4 stats, mini map, grade-coloured profile, steepest-window bracket. Custom background photo, VI/EN, 4 sizes (1620², 1080², 4:5, 9:16), editable texts, custom km range

## Run locally

Requires [Node.js](https://nodejs.org) 20+ (no `npm install` needed - there are no dependencies).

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
npm run plan -- course.gpx --target 9:00   # race plan for a SUB target (--start 05:00 --stops typical --limit 18:00 --fatigue 10 --tech mixed --lang vi)
npm run plan -- course.gpx --target 9:00 --format gpx   # export: json | csv | md | gpx | html (--out file, or - for stdout)
```

## Backend: analysis engine

All of the analysis is in `src/core`. It is plain JavaScript with **no dependencies and no DOM access**, so the same code runs in the browser and in Node (`npm test`, `npm run climbs`). The UI calls exactly two functions: `parseGPX()` and `analyze()`.

<p align="center"><img src="diagrams/backend-analysis-engine.svg" width="330" alt="GPX → parse → profile → segmentation → stats + rank → Analysis"></p>

### Modules

<p align="center"><img src="diagrams/backend-modules.svg" width="440" alt="Import graph of src/core"></p>

Arrows are the real `import` statements, from importer to imported module. `index.js` is the public API, and `stats.js`, `gpx.js`, `geo.js` and `grades.js` import nothing. There are no circular dependencies. Only `dem.js` does I/O.


| Module | Responsibility | Main exports |
|---|---|---|
| `gpx.js` | Regex-based GPX parser: tracks, falling back to routes; named waypoints; track name. Handles namespaces, CDATA, entities and any attribute order. | `parseGPX` |
| `geo.js` | Great-circle distance | `haversine` |
| `profile.js` | Raw points → even-grid, smoothed elevation profile | `buildProfile`, `buildTrack`, `fillElevation`, `resample`, `smooth`, `indexAtKm` |
| `segments.js` | Climb and descent detection | `detectSegments`, `turningPoints`, `mergeLegs`, `trimLeg`, `rankByFiets` |
| `stats.js` | Numbers for any stretch of the profile | `segmentStats`, `steepestWindow`, `segmentForRange`, `fietsIndex`, `climbCategory` |
| `waypoints.js` | Snap checkpoints onto the course → km position | `projectWaypoints` |
| `grades.js` | Grade colour classes; split a stretch into same-colour bins (a helper for consumers such as charts, not part of `analyze()`) | `GRADE_CLASSES`, `gradeClass`, `gradeBins` |
| `dem.js` | Replace elevation with Copernicus GLO-90 DEM, staying inside Open-Meteo's free tier: ≤ 500 points per course (≥ 90 m apart), paced to ≤ 600 points/min, waits out per-minute 429s, cached | `fetchDemElevation`, `DemRateLimitError` |
| `analyze.js` | Runs the pipeline and assembles the result | `analyze`, `DEFAULT_OPTIONS` |
| `strategy.js` | SUB target → grade-adjusted race plan + advice (see [Race strategy](#race-strategy-sub-target)) | `planRace`, `adviseRace`, `projectFromCheckpoint`, `parseDuration`, `fmtPace`, `fmtClock` |
| `daylight.js` | Sunrise / sunset / civil twilight (NOAA equations) and the dark parts of a plan | `sunTimes`, `darkSections`, `guessUtcOffset` |
| `reference.js` | Reference race → VO2max: distance-aware time parsing, plausibility checks, road VDOT, trail calibration on a synthetic course | `parseRaceTime`, `checkReference`, `vo2FromReference`, `syntheticCourse` |
| `climb-plan.js` | The plan for one segment (arrival, climb time, rate, mode, HR, gels, clock ticks), for the poster | `climbStrategy` |
| `improve.js` | Target faster than the fitness estimate → value of each lever, VO2max still needed, feasibility, phased training plan | `improvementPlan`, `trainingPhases`, `weeksUntil` |
| `physiology.js` | Runner profile → %VO2 reserve and estimated HR per section, zones, energy, fitness-based finish, HR cap | `resolveRunner`, `physiologyForPlan`, `sustainableIntensity`, `danielsVdot` |
| `weather.js` | Weather at each station's planned time from Open-Meteo (forecast, recorded or last year) | `fetchLegWeather`, `weatherSource`, `weatherSummary` |
| `plan-export.js` | Race plan → JSON, CSV, Markdown, watch GPX, printable HTML/PDF (see [Exporting the plan](#exporting-the-plan)) | `planRecord`, `exportPlan`, `toGPX`, `toHTML` |
| `race-card.js` | Printable pocket race card from a plan record; imports nothing | `toRaceCardHTML`, `profileSVG`, `CARD_SIZES` |

### Pipeline: GPX → ranked segments

<p align="center"><img src="diagrams/backend-pipeline.svg" width="400" alt="Data at each step of the pipeline with Prenn counts"></p>

Each box is the data after a step, with its Prenn count. The sub-diagram follows one climb, the km 19–22 "đoạn gắt nhất" from the race poster, through the same stages:

<p align="center"><img src="diagrams/backend-pipeline-example.svg" width="340" alt="The km 19–22 climb: candidate → trimmed → stats → rank #2"></p>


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

Steps 3–7 are the segmentation stage:

<p align="center"><img src="diagrams/backend-segmentation.svg" width="360" alt="Segmentation: turning points → merge → trim → stats → keep + rank"></p>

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

**DEM elevation** (`dem.js`, optional). Open-Meteo counts **every coordinate as one API call**. The free tier allows 600 per minute, 5,000 per hour and 10,000 per day for each IP. The module therefore:
- samples at most 500 points, never closer than the DEM's own 90 m resolution (a 52 km course is about 500 points, 105 m apart);
- paces requests so no more than 600 coordinates go out in any rolling minute;
- on HTTP 429 reads Open-Meteo's `reason`. A per-minute limit is waited out with a countdown and retried. Hourly and daily limits stop immediately with a `DemRateLimitError`;
- caches results in `localStorage`, so re-running costs no calls.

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
| `trimM` | 2 m | elevation ignored at each end before trimming | - |

### Race strategy (SUB target)

`planRace(analysis, { targetSec })` in `src/core/strategy.js` turns a finish target into a plan for the whole course.

#### Architecture

<p align="center"><img src="diagrams/backend-strategy.svg" width="380" alt="Race strategy: bins → solve pace → time function → legs, climbs, splits, summary → advice"></p>

The strategy is a layer **on top of** `analyze()`. It reads the `Analysis` object and never re-parses the GPX or re-detects climbs, so the climbs in the plan are the same segments, with the same ranks, as in the table and the poster. Like the rest of `src/core`, `strategy.js` is pure: no DOM, no network, and it runs in the browser and in Node. The only network calls in the strategy layer are in `weather.js` (Open-Meteo, optional), whose result is passed into `planRace` as data.

`planRace()` runs in eight steps, matching the `// 1.` … `// 8.` comments in the code. The diagram groups them: **Bins** = steps 1–2, **Solve pace** = 3, **Time function** = 4, outputs = 5–8, then **Advice**.

| Step | What it does | Prenn, sub 9:00 |
|---|---|---|
| **1 · Bins** | Cuts the 10 m profile into `binM` = 100 m bins. Each bin gets a grade, a `gradeFactor` and a fatigue multiplier, and their product × km becomes its **weight**. 100 m bins smooth out grade noise that a 10 m step would amplify. | 524 bins, factor 0.80–3.80, Σ weight = **66.79** |
| **2 · Aid stations** | Checkpoints strictly inside the course (not start or finish). Each adds `stopSec`. | 6 stations, 12 min |
| **3 · Solve the pace** | *p* = (target − stops) / Σ weight. One division, no iteration. With `flatPaceSec` it runs in reverse. | (32,400 − 720) / 66.79 = **7:54/km** |
| **4 · Time function** | Each bin takes weight × *p* seconds. A cumulative array gives `movingAt(m)` (binary search + interpolation) and `elapsedAt(km)` (moving time + stops already passed). | 8:48 moving + 0:12 stops |
| **5 · legs** | One per aid-station stretch, with D+/D−, time by mode and fluid/carbs to carry | 7 legs |
| **6 · climbs / descents** | Times every `analysis.climbs` / `descents` segment and gives its climb rate and how to move | 12 + 12 |
| **7 · splits** | Every km | 53 splits |
| **8 · summary** | Totals, paces, halves, share of time per mode, total nutrition | finish 14:00 |

Then `adviseRace(analysis, plan)` reads the finished numbers and adds `plan.advice`.

**Design decisions**

- **One time function.** Every time in the plan comes from `movingAt` / `elapsedAt`: legs, climbs, splits, the clock on the chart and the pace band. The parts therefore always add up to the finish time, and stops are counted exactly once. The tests check that splits and legs both sum to the moving time.
- **Linear model → closed-form solve.** Each time effect is a multiplier on a bin's weight, so the total is *p* × Σ weight + stops, and a target gives one exact pace. A full re-plan of Prenn takes about **0.5 ms**, so the panel recalculates on every keystroke without debouncing.
- **Computation separate from advice.** `planRace` produces numbers only. `adviseRace` is a list of rules over those numbers, each producing `{kind, priority, text}`. The wording lives in a template table, `T.vi` / `T.en`, so a new language is one more entry in `T`, and a new tip is one more `add(kind, priority, text)` call.
- **Same function everywhere.** The UI panel (`src/ui/strategy-panel.js`) only reads form fields into options and renders the returned `Plan`; it has no planning logic of its own. The CLI (`npm run plan`) and the tests call the same `planRace`, so what you see in the browser, in the terminal and in the tests is the same calculation.
- **Easy to extend.** A new effect, such as heat or a night section, is another multiplier in the step 1 weight. Pacing stays linear and the solve in step 3 doesn't change. A new output, such as hourly checkpoints, is another aggregation over `movingAt` in steps 5–8.

#### Model and outputs

**Time model.** The course is cut into 100 m bins. Each bin costs

> time = *p* × km × **gradeFactor**(grade) × **fatigue**(x)

- **gradeFactor**: the energy cost of running at that gradient, relative to flat, from Minetti et al. (2002): *C(i) = 155.4i⁵ − 30.4i⁴ − 43.3i³ + 46.3i² + 19.5i + 3.6* J/kg/m, divided by 3.6. At 12% it is 1.8× flat, at 18% 2.3×, at 25% 3.0×. On descents the curve would allow unrealistic speeds on trails, so the factor has a floor set by technicality: `smooth` 0.7, `mixed` 0.8 (default), `technical` 0.95.
- **fatigue**: a drift from 1 at the start to 1 + `fatigue` (default 10%), reached at 90% of the course and then held flat. Uphill bins get half of it. This follows GPS studies of mountain ultras: runners slow down until about 70–90% of the race and speed up again in the last 10%. Speed loss was −2.9% on flat, −2.6% downhill and only −1.3% uphill in one study, and greater on flat and downhill than uphill in another [[5]](#references) [[6]](#references).
- *p* is the **flat-equivalent pace**. Aid-station stops are added on top (see below).

**Aid-station stops.** A fixed stop at every checkpoint is unrealistic: a water point, a food station and a drop-bag station take very different times, and so do different runners. Each station's stop is

> stop = **base**(runner style, station type) × (1 + 0.3 × progress)

| Runner style | water | aid (default) | major |
|---|---|---|---|
| `racer` | 0.5 min | 1.5 min | 4 min |
| `typical` (default) | 1 min | 3 min | 7 min |
| `relaxed` | 2 min | 5 min | 12 min |

The bases follow coaching guidance: about 2–4 min at a medium station with food and supplies, and 5–10 min at a major one with gear change, food and medical [[1]](#references). Time-focused runners barely stop, while first-timers build in margin, including extra time at aid stations [[2]](#references). Some runners cap every stop at 5 min, or 10 at most [[3]](#references). The +30% by the finish is an assumption: later stops involve more eating and fixing, and slower decisions. You can set each station's type and override its minutes in the plan table (`stationTypes`, `stopMinutes`), or use one fixed `stopSec` for all.

For scale, one CTS coach's athlete was stationary for fewer than 60 of 1,062 minutes, moving 94.4% of the race [[4]](#references). On Prenn at sub 9:00, the `typical` style gives 20 min (3.8%), `racer` 10 min (1.9%) and `relaxed` 34 min (6.3%).

The total time is linear in *p*, so a target has exactly one solution: *p* = (target − stops) / Σ weights. Every other number follows from *p*. Giving `flatPaceSec` instead runs it the other way ("what finish time does a 7:30 flat pace give?").

**Outputs.**

| Output | Contents |
|---|---|
| `summary` | finish time and clock, flat-equivalent pace, average moving pace, km-effort (km + D+/100) and pace per km-effort, moving vs stopped time, first vs second half, time share per mode, total nutrition |
| `legs` | one per aid-station stretch: distance, D+/D−, moving time, pace, arrival time and clock, time per mode, fluid / carbs / sodium to carry |
| `climbs`, `descents` | each detected segment: planned time, climb rate (VAM, m/h), how to move (run · run/walk · power-hike), start clock |
| `splits` | every km: D+/D−, split, pace, elapsed, clock |
| `advice` | prioritised, rule-based tips in Vietnamese or English (see below) |

**Movement modes** depend on grade **and** planned speed: run < 6% · run/walk 6–15% · power-hike ≥ 15%, **or** on 6–15% when the planned speed is below 1.6 m/s (≈ 10:25/km) · downhill · steep descent ≤ −12%. On steep trails almost everyone is better off hiking. On the flat, the most economical walking speed is about 1.5–1.6 m/s, so "running" slower than that wastes energy [[7]](#references).

**Advice rules.**
- an overview of what the target requires, plus the margin against the race time limit if one is given (a warning when it's under 30 min or 5%, an error when the plan exceeds it);
- a feasibility warning when the flat-equivalent pace is faster than 4:00/km or slower than 11:00/km;
- the planned arrival at the first aid station (don't start too fast);
- the two hardest climbs (by FIETS): time, climb rate, how to move, start clock, and poles when power-hiking ≥ 200 m;
- the biggest descent, with different wording when it leads to the finish;
- the longest stretch without aid, with fluid and carbs to carry;
- whether the climbing is front- or back-loaded;
- the share of time spent hiking, as a training note;
- the effect of fatigue drift;
- the aid-station time budget: total stop time, its share of the race, and the fact that 1 extra minute per station costs *n* minutes;
- keep effort even rather than pace: even pacing goes with faster UTMB finishes [[8]](#references);
- train descents: better finishers run downhill relatively faster [[9]](#references);
- total nutrition (default 60 g carbs, 500 ml fluid and 400 mg sodium per hour) with sodium per litre. The ISSN suggests more than 575 mg/l [[10]](#references). 60–90 g/h of carbs is the common recommendation, but observed intakes are often 22–63 g/h, so the advice says to train the gut first [[11]](#references). General guidance only.

**Prenn 55K, sub 9:00, start 05:00, `typical` stops, 18:00 limit:** flat-equivalent 7:51/km, average 9:55/km, 6:53 per km-effort, 20 min of stops, 9:00 inside the limit. Planned arrivals: CP L1 06:15, CP C1 07:07, CP C2 08:11, CP 14 09:39, CP15 11:31, CP16 12:37, finish 14:00. The km 19–22 climb is a power-hike of about 40 min at ≈ 485 m/h.

The official ITRA course is 51.43 km with +2,127 m, a 05:00 start, an 18:00 time limit and 6 aid stations [[12]](#references). The GPX gives 52.35 km and +2,318 m after smoothing, and the app finds the same 6 checkpoints.

The model is a planning aid, not a prediction. It does not know about heat, night sections, technical footing beyond the descent floor, or the runner's own strengths, so adjust it with your experience.

#### Exporting the plan

In the app, pick a format under **Xuất kế hoạch** and press **Xuất**. From the terminal, use `npm run plan -- … --format <fmt>`. Every format is rendered from one plain, versioned **plan record** (`planRecord()`), so they all contain the same numbers. The record includes your station types, stop overrides and cut-offs.

| Format | What you get | Use it for |
|---|---|---|
| **PDF** | A print-ready A4 report: summary cards, the pace chart, all advice, the aid-station plan (arrive, stop, leave, cut-off, what to carry), climbs and per-km splits. It opens the browser's print dialog, so choose *Save as PDF*. | printing, sharing with crew |
| **GPX (watch)** | The course track plus waypoints named with planned times: aid stations (`CP C2 08:11`), climb starts (`Climb 2 08:24`) and the finish. Details (km, stop, leave time, cut-off, carry) are in each waypoint's description. The original GPX points are kept, so distances on the watch match the course. | COROS / Garmin / Suunto navigation: the watch shows the next waypoint with its planned time |
| **Markdown** | The same report as text with tables | notes, chat, GitHub |
| **JSON** | The full record, `format: "gpx-climb-analyzer/race-plan"`, `version: 1` | other tools, spreadsheets, archiving |
| **CSV** | One sheet with a `section` column (station · climb · descent · km) | Excel / Google Sheets |
| **HTML** | The PDF report as a page, without the print dialog | web sharing |
| **Pocket race card** | A double-sided card to carry with your bib (see below) | race day, in the bib pocket |
| **Pace band** | A narrow strip with stations, planned times and cut-offs | taping to a pole or wrist |

**Pocket race card** (`src/core/race-card.js`). It is printed in black on white, and the course profile is an SVG, so it stays sharp at any size.

- **Front:** course name, SUB target, start → finish clock, time limit and a blank BIB field. Below that, the course profile with climbs shaded and every aid station marked with its planned arrival time. Then a table with one row per station: km, D+/D−, pace, arrival time (in large type), cut-off, and what to carry (ml of water and number of gels).
- **Back:** fuel per leg (time, water, gels, sodium), the key climbs with their start clock, three or four short reminders (start easy, how to take the hardest climb, the longest leg, how often to eat), lines for notes, and an SOS / race HQ line.

| Size | Page | Notes |
|---|---|---|
| `a6` (default) | 105 × 148 mm, 2 pages | print double-sided, flipping on the short edge |
| `a4fold` | A4 sheet | front and back side by side: cut along the outer line and fold on the dashed middle line, giving a double-sided A6 card |
| `a7` | 74 × 105 mm, 2 pages | smallest; the back drops the notes lines and shows 3 climbs and 3 reminders |

Gel counts use **Carb mỗi gel** (default 25 g). Print at **100% / actual size** with no margins, and keep the card in a small zip bag. CLI: `npm run plan -- course.gpx --target 9:00 --format card --card a4fold --gel 25`.


#### Compared with COROS Pace Strategy

COROS Pace Strategy (in the COROS app, built with Kilian Jornet) is the closest product to this planner, so the planner borrows its workflow. COROS sets a pace for every segment from the elevation profile and the runner's fitness [13]. You pick a target time with a slider, then choose positive or negative splits, and you can edit any single segment, which changes the total [13]. For route plans it adds aid-station stop times, weather along the course when the race is within 3 days, and an ETA for each waypoint [13][14]. The Kilian article also mentions sunset, so you know at which aid station to pick up the headlamp [15].

| COROS | This planner | Where |
|---|---|---|
| Target time slider, pace per segment | `targetSec` → closed-form solve on Minetti weights | `planRace` |
| Fitness data from the watch | No watch data, so you pick **Kiểu VĐV / runner type**: `climbEffort` −1 (save on climbs) … +1 (strong climber) scales the uphill premium by ±15%. The target time is unchanged; the other sections absorb the difference | `climbEffort` |
| Positive / negative splits | **Chiến lược chia tốc độ**: `fatigue` from −5% (negative split) to +20% | `fatigue` |
| Edit a segment (changes the total) | Edit a leg's moving time to **lock** it. Here the total stays on target and the unlocked legs rebalance, because the target is the input. Bins break exactly at aid stations, so a lock is exact to the second | `legTimes` |
| Aid-station stop time | Stop model by station type and style, longer later in the race, editable per station | `stopProfile`, `stopMinutes` |
| Weather per segment (≤ 3 days) | Open-Meteo at each station's planned clock time. Up to 16 days ahead it uses the forecast; past dates use recorded weather; further ahead it shows the same day last year as a guide. It adds advice for heat (feels-like ≥ 26 °C), cold (≤ 10 °C), rain (≥ 40%) | `weather.js` |
| Sunset / headlamp | Dawn, sunrise, sunset and dusk for the race date. Dark sections become an advice line and a reminder on the pocket card | `daylight.js` |
| Waypoint ETA, plan adjusts as you go | **Ngày đua / Race day**: enter the station and your actual clock time. It shows ahead/behind, the pace ratio, new ETAs, cut-off margins and the finish. The remaining plan is scaled by the ratio so far (CLI: `--checkin "CP C2=08:40"`) | `projectFromCheckpoint` |

What COROS does that a static page cannot: live guidance on the watch, and a post-race comparison with the recorded run [14]. A post-run comparison from an uploaded activity GPX is a possible next step here.

CLI flags for these: `--climb -1|0|1`, `--fatigue -5`, `--lock "CP C2=1:10"` (repeatable, `finish=` for the last leg), `--date 2027-01-24`, `--utc 7`, `--checkin "CP C2=08:40"`.


#### Heart rate and runner physiology

Without a runner profile the plan is built from the course alone: it tells you *how* to split a target, not whether the target suits you. With a profile, **Thể trạng VĐV / Runner profile** (all fields optional, saved in your browser), the same plan also shows how hard each section is for you.

| Input | Used for | If empty |
|---|---|---|
| Weight, pack | Energy (kcal); the pack raises the cost of every metre by (body + pack) / body | no energy figures |
| Age, resting HR, max HR | HR = HRrest + %VO2R · (HRmax − HRrest) | HRmax = 208 − 0.7 · age (Tanaka 2001) |
| VO2max *or* a recent race | Intensity of each section; fitness-based finish | race → Daniels VDOT; else 15.3 · HRmax / HRrest (Uth 2004), rough |

How it works, per 100 m section of the plan:

1. **Oxygen cost.** VO2 = 3.5 + C · v · load · econ / 20.1 (ml/kg/min). C is the Minetti cost for the grade with two trail corrections: a floor on descents (braking on technical ground costs more than the smooth-downhill curve) and a terrain factor (smooth 1.00, mixed 1.08, technical 1.15). econ adds 6% over the first 2 h, because running economy gets worse as you run: well-trained marathoners lost 5.8% in economy after 120 min (Zanini et al. 2025).
2. **Intensity.** It is expressed as a fraction of VO2 reserve. %HRR tracks %VO2R closely in incremental tests (Swain & Leutholtz 1997), so the plan converts it to heart rate. In long steady exercise %HRR rises faster than %VO2R (Wynne et al.), so the model adds up to +5% HRR of **cardiac drift** over the first 2 h.
3. **What you can hold.** Mean race HR falls with race length: 164, 150, 138 and 119 bpm for trail races of 2.5, 6.3, 11.6 and 25 h (Front. Physiol. 2020 study of 25–160 km trail races). Expressed as %HRR, these give `sustainableIntensity(t)`.
4. **Fitness-based finish.** The planner searches for the target T at which the plan's average intensity equals what runners hold for a race of length T. Example on Prenn with a 1:50 half-marathon (VDOT 40): about **9:08**; a 1:30 half gives about 6:45 and a 2:20 half about 13:45.
5. **HR cap (optional).** Choose *Tự động* (what you can hold for the target + 8% HRR, about the top of Z3) or a number. Any section whose estimated HR would go over the cap is given the time it takes *at* the cap. The time lost is made up on the remaining sections so the finish stays on target. If the cap can't be held at that target, the plan says so, ignores the cap, and points to the fitness estimate.

**Deploys and browser cache.** The Pages workflow stamps every JS/CSS URL with the commit (`?v=abc1234`), so a browser never mixes files from two deploys. Optional page parts (poster, strategy, science) are started in a guarded way after the GPX handlers, so they can never stop a file from loading, and if the app fails to start the page asks for a reload instead of doing nothing.

**Strategy on the poster.** With a race plan, the poster of the highlighted climb gets a strategy row (option *Chiến thuật*, on by default):
- the plan pill (`KẾ HOẠCH SUB 9:10`) and where the climb starts (`2.7 km sau xuất phát`, `0.8 km sau CP C2`);
- four figures: arrival at the foot, climb time, climb rate (m/h), and estimated HR (or the movement type when there is no runner profile);
- one line of tactics from the plan: power-hike with poles / run, gels at the foot, `HR ≤ cap`, headlamp, heat, a CP mid-climb;
- clock ticks under the profile every 5 / 10 / 20 min, with arrival and top times in the accent colour.

The **🖼 Poster** button on each row of the strategy climbs table puts that climb on the poster. The strategy export menu adds *Poster dốc đang chọn + chiến thuật (PNG)* and *Poster 3 dốc chính + chiến thuật (in / PDF)*, a printable page with the three hardest climbs (4:5), one per A4 page. The data comes from `climbStrategy(analysis, plan, segment)` in `src/core/climb-plan.js`, which works for any segment, including custom km ranges.

**Poster panel** is an expandable section, collapsed by default since the strategy is the main part: click its heading to expand or collapse it. The choice is remembered in the browser.

**Science section on the site.** The **Khoa học / Science** button in the header jumps to a bilingual (VI/EN) section with 12 parts: pipeline, course processing, energy cost by grade, run vs hike, fatigue and split strategy, the time solve, aid-station stops, fuel, physiology and heart rate, daylight and weather, race-day re-projection, and the model's limits. Its four charts (energy cost by grade, fatigue shape, intensity held vs race duration, stop minutes) and the grade slider are drawn from the model's own functions in `src/ui/science.js`, so they always match the code. The Vietnamese text uses an academic register with the terms Vietnamese trail runners use (CP, COT, power hike, đổ dốc), and every part links to the matching README section.

**Explain tooltips.** Hover (or tap) any summary card marked ⓘ to see how that figure was computed from this plan's numbers: the pace solve, km-effort, each station's stop, sun times, the fitness search, HR and zones, energy. Hover the pace chart to see the full simulation of the 100 m section under the cursor: grade → Minetti cost → grade factor (descent floor, runner type) → fatigue → weight → time (or the HR cap) → pace and mode → VO2 → %VO2R → HR. Built by `src/ui/explain.js` from the plan alone.

Outputs: estimated HR line on the pace chart (pink, right axis, dashed cap), HR per leg and per climb, time in Karvonen zones Z1–Z5, average HR, kcal and how much of it your carbs cover, advice lines, the cap on the pocket card, and a `physiology` block in the JSON export. CLI: `--weight 62 --age 35 --hrrest 52 --recent 21.1=1:50 --hrcap auto`.

What it means for pacing: the base plan already spreads **equal effort** over the course (time follows the energy cost of each grade), so its HR line is fairly flat. It creeps up with drift and dips on runnable descents. The cap matters most later in the race, with the *strong climber* runner type, or with an ambitious target. On race day HR is a brake for the first half. Late in an ultra, fatigue can keep HR unusually low, so trust perceived effort more.

Limits: these are population equations, not a lab test. HRmax by age has an error of about ±10 bpm, so a measured HRmax is worth much more than any other field. Heat, altitude, sleep and caffeine all shift HR; the plan does not model them.


#### Recommended finish time and improvement plan

The strategy panel now runs in three steps: **1 · runner profile**, **2 · recommended finish time**, **3 · target & settings**.

**Recommended time first.** With a VO2max or a recent race, the app computes the finish time your fitness supports *before* you set a target (see Heart rate and runner physiology), with a range for ±3% of HR reserve held. With no target typed, the plan uses it, rounded up to 5 min. "Use as target" fills it in.

**Reference race (thành tích tham khảo).** The recommendation is only as good as this input, so it has a fixed structure: race type (road / trail), distance (5 km, 10 km, half, marathon or custom), D+ for trail, and time. A check line under it shows how it was read, e.g. *✓ 10 km · 0:48:00 · 4:48/km → VO2max 42.0*, or what is wrong with it.

- **Time parsing is distance-aware.** `48:00` for 10 km is 48 minutes; `1:50` for a half is 1 h 50; `h:mm:ss` is never ambiguous; `1h50`, `48p`, `48m` and `1 giờ 50 phút` also work. The earlier free-text field read `10k 48:00` as 48 hours, which gave a negative VO2max and absurd recommendations. Saved profiles in the old format are migrated with the new parser.
- **Plausibility checks.** Pace must be within 2:30–15:00/km on road and 3:00–40:00/km on trail, and VO2max within 20–85. A rejected result is flagged and never replaced silently.
- **Road** results use Daniels' VDOT. **Trail** results are calibrated with this model: a synthetic course with the same km and D+ is built (climbs of ~400 m, 35% up / 35% down / 30% flat, a CP every ~10 km), and VO2max is solved so the predicted finish on it equals the race time. Check: a 52 km / +2300 m race in 9:08 gives 9:17 on Prenn (52 km / +2318 m); a 1:50 road half gives 9:09.
- **No recommendation from heart rate alone.** The Uth estimate (15.3 × HRmax / HRrest) is still used for HR zones, but not for the recommended time. For a runner with HRmax 184 and resting HR 52 it says VO2max 54, which would predict Prenn in about 6:15.

CLI: `--recent 10=48:00`, `--recent hm=1:50`, `--recent 30=4:30:00 --recent-type trail --recent-dplus 1500`.

**Sex and height.** Sex (optional) changes only the age-based HRmax: women get Gulati (2010), 206 − 0.88 × age; men and unspecified get Tanaka. Sex does not change the recommended time, because VO2max or a race result already describes the runner. Height is not asked for: energy cost in the model is per kg of body mass, so height would change no output.

**Improvement plan** (shown when the target is ≥ 2% faster than recommended). Each factor is applied in turn and re-computed with the same model:

| Factor | Type | Model change |
|---|---|---|
| Racer-style stops | race day | stop style → racer |
| Lighter pack | race day | pack −1 kg (not below 1.5 kg) |
| Durability | training | +2% of HR reserve held over the race (assumption) |
| Descending skill | training | descent time floor −0.05 (~6% faster). Measured directly, as time saved on descents at the same pace elsewhere, because in a cost-per-metre model energy doesn't depend on speed |
| Aerobic fitness | training | VO2max needed for the rest, by bisection |

Reachable VO2max gain = rate × (weeks − taper weeks) / 4, capped at 12%. The rate is a model assumption by level: 3% (VO2max under 40), 2% (40–50), 1% (50–60), 0.3% (60+) per 4 weeks. This follows the evidence that beginners improve quickly and highly trained runners barely move. Weeks come from the race date, or 12 if none is set. If the gain needed is beyond reach, the plan gives a **realistic target** with a "use as target" button.

The **training plan** has four phases: base ~40%, build ~35%, peak (the rest), taper (2 weeks if ≥ 8 weeks). Weekly climbing is 0.6 / 0.9 / 1.2 × the course D+; the long run 30 / 45 / 60% of the target time (capped 2.5 / 4 / 6 h). These are rules of thumb. Sessions are picked from the levers: VO2max intervals when aerobic fitness is short, hill repeats at the hardest climb's grade, descending practice, gut training up to your carbs per hour, back-to-back weekends, CP stop drills. The taper follows Bosquet et al. (2007): about 2 weeks, volume −41–60%, intensity kept.

CLI: `--sex f|m`, `--weeks 12`; with a runner profile and a target faster than the estimate, `plan.js` prints the levers, the VO2max needed, the verdict and the phases.


#### References

1. CT Yeh — *Ultramarathon Time Management: Calculating Cutoff Times and Aid Station Stops* — https://ctyeh.com/articles/5216?lang=en
2. CTS (TrainRight) — *How to Build an Ultramarathon Race Strategy* — https://trainright.com/how-to-build-an-ultramarathon-race-strategy/
3. UltraSignup Trailhead — aid-station strategy for a first ultra — https://trailhead.ultrasignup.com/?p=11614
4. CTS (TrainRight) — *Pacing for endurance events: 6 things you need to know* — https://trainright.com/pacing-endurance-events-6-things-need-know/
5. Kerhervé et al. (2015) *The Dynamics of Speed Selection and Psycho-Physiological Load during a Mountain Ultramarathon*, PLOS One — https://pmc.ncbi.nlm.nih.gov/articles/PMC4687124
6. Kerhervé et al. (2016) *Pacing during an ultramarathon running event in hilly terrain*, PeerJ 4:e2591 — https://peerj.com/articles/2591
7. CTS (TrainRight) — *The science behind when to run vs. when to hike* (summarising Ortiz et al. 2017 and Giovanelli et al. 2015) — https://trainright.com/the-science-behind-when-to-run-vs-when-to-hike/
8. *Even Pacing Is Associated with Faster Finishing Times in Ultramarathon Distance Trail Running — UTMB 2008–2019* — https://pmc.ncbi.nlm.nih.gov/articles/PMC7578994
9. Genitrini et al. (2022) *Downhill Sections Are Crucial for Performance in Trail Running Ultramarathons*, J Funct Morphol Kinesiol — https://pmc.ncbi.nlm.nih.gov/articles/PMC9680470
10. Tiller et al. (2019) *ISSN Position Stand: nutritional considerations for single-stage ultra-marathon training and racing* — https://pmc.ncbi.nlm.nih.gov/articles/PMC6839090/
11. Wardenaar et al. (2018) *Real-Time Observations of Food and Fluid Timing During a 120 km Ultramarathon*, Front. Nutr. — https://www.frontiersin.org/articles/10.3389/fnut.2018.00032/full
12. ITRA — Prenn Trail Summit 2026, 55KM The Challengers — https://itra.run/Races/RaceDetails/Prenn.Trail.Summit.55KM...THE.CHALLENGERS/2026/113651
13. COROS Support — *Pace Strategy* — https://support.coros.com/hc/en-us/articles/47115766323348-Pace-Strategy
14. COROS — *5 COROS Features That Improve Your Trail Race Execution*; *Six Vital COROS Features for Trail Runners* — https://coros.com/stories/latest-news/trail-race-day-features · https://coros.com/au/stories/latest-news/c/six-features-for-trail
15. COROS — *The Algorisme: Pace Strategy* (Kilian Jornet) — https://coros.com/stories/more-than-splits/c/kilian-jornet-pace-strategy
16. NOAA Global Monitoring Laboratory — *Solar calculation details* — https://gml.noaa.gov/grad/solcalc/calcdetails.html
17. Open-Meteo — Weather forecast API and Historical weather API — https://open-meteo.com/en/docs · https://open-meteo.com/en/docs/historical-weather-api
18. Swain DP, Leutholtz BC (1997) *Heart rate reserve is equivalent to %VO2 reserve, not to %VO2max*, Med Sci Sports Exerc 29(3):410–4
19. Wynne JL, Swain DP et al. *Heart Rate Reserve and VO2 Reserve Are Not Interchangeable During Prolonged Exercise*, J Clin Exerc Physiol — https://jcep.kglmeridian.com/downloadpdf/view/journals/ceph/12/3/article-p65.pdf
20. *Cardiac alterations after trail races of 25, 50, 80 and 160 km* (race HR by distance), Front Physiol 2020 — https://pmc.ncbi.nlm.nih.gov/articles/PMC7531437/
21. Zanini M, Folland JP, Blagrove RC (2025) *The effect of 90 and 120 min of running on the determinants of endurance performance*, Scand J Med Sci Sports — https://pubmed.ncbi.nlm.nih.gov/40375575/
22. Daniels J, Gilbert J (1979) *Oxygen Power* (VDOT); Tanaka H et al. (2001) *Age-predicted maximal heart rate revisited*, JACC; Uth N et al. (2004) *Estimation of VO2max from the ratio between HRmax and HRrest*, Eur J Appl Physiol
23. Gulati M et al. (2010) *Heart rate response to exercise stress testing in asymptomatic women: the St. James Women Take Heart Project*, Circulation 122:130–7 — https://pubmed.ncbi.nlm.nih.gov/20585008/
24. Bosquet L et al. (2007) *Effects of tapering on performance: a meta-analysis*, Med Sci Sports Exerc 39(8):1358–65 — https://pubmed.ncbi.nlm.nih.gov/17762369/
25. Bacon AP et al. (2013) *VO2max trainability and high intensity interval training in humans: a meta-analysis*, PLoS One — https://pmc.ncbi.nlm.nih.gov/articles/PMC3774727

### Data model

<p align="center"><img src="diagrams/backend-data-model.svg" width="440" alt="Data model ERD: Analysis, Profile, GridPoint, Segment, Window, Checkpoint"></p>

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
  core/                    analysis engine - pure functions, no DOM, runs in Node too
    gpx.js                 GPX parser (tracks, routes, waypoints)
    geo.js                 haversine distance
    profile.js             distance, resampling, elevation smoothing
    segments.js            turning points, merging, trimming → climbs/descents
    stats.js               per-segment stats, steepest windows, FIETS, category
    grades.js              grade colour classes + binning
    waypoints.js           snap checkpoints onto the course
    dem.js                 Open-Meteo DEM elevation
    analyze.js             top-level analyze() + DEFAULT_OPTIONS
    strategy.js            SUB target → race plan (grade-adjusted pacing) + advice
    daylight.js            sun times, headlamp sections
    physiology.js          runner profile → intensity, HR, zones, energy, fitness estimate
    reference.js           reference race → VO2max (road VDOT, trail calibration)
    improve.js             improvement plan: levers, VO2max needed, feasibility, training phases
    weather.js             Open-Meteo weather per station
    plan-export.js         race plan → JSON · CSV · Markdown · watch GPX · HTML/PDF report
    race-card.js           pocket race card (A6 / A7 / A4 cut & fold) with SVG course profile
    index.js               public API
  poster/
    render.js              poster renderer (Canvas 2D), one function per layer
    texts.js               VI/EN wording + auto-generated title/description
    canvas.js              font, wrapping, grain helpers
  ui/                      components: map-view, profile-chart, segment-table,
                           poster-panel, summary, settings, store, dom, format
samples/                   55 km Prenn Trail Summit 2026 GPX
tests/                     node:test suites (parser, engine, Prenn regression)
scripts/                   serve.js (local server), climbs.js + plan.js (CLI)
vendor/leaflet/            Leaflet 1.9.4 (BSD-2)
fonts/                     Barlow Condensed (SIL OFL 1.1) with Vietnamese subset
```

Grade colours used across the app: `<3%` grey · `3–6%` green · `6–9%` yellow · `9–12%` orange · `12–16%` red · `≥16%` dark red.

## Licences

Code: MIT. Leaflet: BSD-2-Clause. Barlow Condensed: SIL Open Font License 1.1. Map data © OpenStreetMap contributors; OpenTopoMap CC-BY-SA; DEM © Copernicus via Open-Meteo (CC BY 4.0).
