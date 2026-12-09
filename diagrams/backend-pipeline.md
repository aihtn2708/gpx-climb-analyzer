# Pipeline — GPX → ranked segments (data view)

![Pipeline — data view](./backend-pipeline.png)

Source: [`backend-pipeline.dot`](./backend-pipeline.dot) · vector: [`backend-pipeline.svg`](./backend-pipeline.svg)

## What it shows

What the data looks like after every step of `analyze()`, for the bundled 55 km Prenn Trail Summit 2026 course with default options. Each box is a data state with three rows: its name, its type or shape, and the Prenn numbers. Each arrow is the operation that produces the next state, with its default parameter.

| State | Prenn 55K |
|---|---|
| GPX XML | 1.96 MB, 18,101 `<trkpt>`, 7 `<wpt>` |
| Gpx | 18,101 points, 6 named waypoints (the unnamed `0,0` one is dropped) |
| Track | 18,061 points (40 duplicates removed), 52.35 km |
| Profile grid | 5,236 points every 10 m, raw ascent +2,424 m |
| eleSmooth | ascent +2,318 m after 60 m smoothing |
| Turning points → legs → merged → trimmed | 49 → 24 → 24 → 24 |
| Ranked | 12 climbs (12 dropped for gain < 50 m), 12 descents |
| Checkpoints | 6 snapped, at most 3.9 m off course |

The yellow notes **follow one climb**, the km 19–22 "đoạn gắt nhất" from the race poster, through each stage:
- It starts as the leg km 18.09 → 21.84 beginning at CP C2.
- Trimming cuts the 0.99 km flat lead-in, giving km 19.08 → 21.81 (the poster says 19.09).
- `segmentStats` gives 2.73 km, +330 m, 12.1% average, steepest 1 km 18.2% from km 20.64, FIETS 4.00.
- It ends up ranked #2.

## Why this diagram type

The [backend overview](./backend-analysis-engine.md) is **function-centric**: which code runs. This one is **data-centric**: what the data is between functions. That makes it easier to reason about sizes, invariants and where a number on the poster comes from. Graphviz was used for the same reasons as the other diagrams: HTML-table nodes, aligned side notes (`rank=same`) and a strictly vertical main chain.

## Design decisions

- **Main chain** runs straight down. Checkpoints are a dashed side branch. Descents are a dotted orange arrow, because they re-run the segmentation steps on the negated profile.
- **Colours** follow the stage: blue = input/output, grey = parsing and checkpoints, green = profile, orange = segmentation, purple = statistics. Yellow notes are the worked example.

## Assumptions

All numbers were measured with Node 22 on the bundled sample and default `DEFAULT_OPTIONS`. Other files and options give different counts.
