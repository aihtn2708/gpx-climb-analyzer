# Data model — entity-relationship diagram

![Data model ERD](./backend-data-model.png)

Source: [`backend-data-model.dot`](./backend-data-model.dot) · vector: [`backend-data-model.svg`](./backend-data-model.svg)

## What it shows

Every object the backend creates, drawn as entities with their fields and types, and how they relate in crow's-foot notation. Counts in brackets are from the Prenn 55K sample.

**Input** (`parseGPX`):
- `Gpx` has 2 or more `GpxPoint`s (18,101) and 0 or more named `GpxWaypoint`s (6).

**Result** (`analyze`):
- `Analysis` is the root: exactly one `Options` and one `Profile`, plus zero or more `Segment`s through two relationships (`climbs` 12, `descents` 12) and zero or more `Checkpoint`s (6).
- `Profile` stores its data as parallel `Float64Array`s, column-oriented. Each index *i* is drawn as a row of the `GridPoint` entity (5,236 rows, one per 10 m).
- `Segment` and `Window` refer to the profile only through **grid indices** `i0` and `i1`, shown as blue foreign keys. They never copy profile data.
- Each `Segment` has 0–3 `Window`s (`max100`, `max500`, `max1k`). A window is null when the segment is shorter than it: 7 of the 12 Prenn climbs have no `max1k`.
- Grey dashed lines are **lineage**: which pipeline step turns input entities into result entities. GPX points are resampled into grid points. Each waypoint becomes 0 or 1 checkpoint, depending on whether it is within 300 m of the course.

## Why an ERD

The backend has no database, but its result is a small relational structure: a root, 1-to-1 parts, 1-to-many collections, and index references acting as foreign keys. An ERD shows cardinality (which fields can be null, which collections can be empty) more precisely than the previous Mermaid class diagram.

## Design decisions

- **Logical keys.** JavaScript objects have no ids, so PK and FK mark the *logical* keys: the array index `i` for grid points, `(type, rank)` for segments, and `(segment, role)` for windows.
- **Colours** match the other backend diagrams: yellow = Analysis / Options, green = profile, orange = segments, purple = windows, grey = input and checkpoints.
- **Layout:** input on top, result below, notation legend at the bottom, so it reads top-down and stays narrow.
- It was rendered with Graphviz using crow's-foot arrowheads (`teetee`, `crowodot`, …). The dedicated `erd` renderer via kroki.io was not reachable from the build environment.

## Assumptions

Fields are taken from the actual objects returned by `parseGPX` and `analyze` (introspected in Node 22). Derived-only values, such as `km = dist[i] / 1000`, are annotated in the type column.
