# Backend — analysis engine (`src/core`)

![Backend — analysis engine](./backend-analysis-engine.png)

Source: [`backend-analysis-engine.dot`](./backend-analysis-engine.dot) · vector: [`backend-analysis-engine.svg`](./backend-analysis-engine.svg)

## What it shows

The complete path a GPX file takes through the analysis engine, from raw text to the `Analysis` object that the web UI, the CLI (`npm run climbs`) and the tests consume. Each box is one function, grouped by the module (file) it lives in. Each arrow is labelled with the data passed along it, plus the counts produced for the 55 km Prenn Trail Summit 2026 sample:

1. **gpx.js**: `parseGPX` turns XML into points and named checkpoints (18,101 points, 6 checkpoints).
2. **dem.js** (optional, dashed): `fetchDemElevation` replaces elevations with Copernicus GLO-90 values from Open-Meteo.
3. **analyze.js**: `analyze(gpx, options)` merges the options with `DEFAULT_OPTIONS` and runs the pipeline.
4. **profile.js + geo.js**: haversine distance, fill missing elevation, resample to a 10 m grid (5,236 points), 60 m moving-average smoothing.
5. **segments.js**: hysteresis turning points (49) → rising legs (24) → merge across small dips → trim flat ends. This runs twice: on the profile for climbs and on the negated profile for descents.
6. **stats.js**: `segmentStats` computes length, gain, average grade, steepest 100 m / 500 m / 1 km windows, FIETS and category.
7. **segments.js**: keep segments with gain ≥ 50 m and |avg| ≥ 3%, then rank them by FIETS (12 climbs, 12 descents).
8. **waypoints.js**: snap checkpoints onto the profile and drop any more than 300 m off course.

## Why this diagram type

A **Graphviz (DOT) flow with module clusters** was chosen over the alternatives:
- A *sequence diagram* has no calls between services to show, since this is a single in-process pipeline.
- A *C4 component diagram* would show which modules depend on which, but not the order of the steps or the data at each one.
- A *Mermaid flowchart* is already used in the README; Graphviz gives finer control over clusters, HTML labels (formulas, parameters) and a strictly vertical layout.

## Design decisions

- **Top-to-bottom** single main column so it reads like the code runs. Side branches (DEM, checkpoints) sit to the right.
- **Colours encode the role of each stage:** blue = external input/output data · green = profile building · orange = segmentation · purple = statistics · grey = parsing/orchestration · yellow = the entry point `analyze()`.
- **Dashed** = optional or side data (DEM lookup, waypoints, consumers). **Dotted** = rejected segments.
- `segments.js` appears as two clusters, detection and filter & rank, because `stats.js` runs in between. This keeps the flow linear instead of looping back.
- Default parameters are written inline (`tol = 10 m`, `c = 2%`, …) so the diagram doubles as a cheat sheet for `DEFAULT_OPTIONS`.

## Assumptions

- Counts are from the bundled Prenn sample with default options. The timing and memory figures in the README are from Node 22.
- The UI layer (map, chart, table, poster) is deliberately reduced to one "consumers" box, because this diagram is about the backend only.

## Re-render

```bash
dot -Tpng -Gdpi=110 diagrams/backend-analysis-engine.dot -o diagrams/backend-analysis-engine.png
dot -Tsvg diagrams/backend-analysis-engine.dot -o diagrams/backend-analysis-engine.svg
```
