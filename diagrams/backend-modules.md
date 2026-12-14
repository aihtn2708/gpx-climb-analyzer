# Backend modules — import graph of `src/core`

![Backend modules — import graph](./backend-modules.png)

Source: [`backend-modules.dot`](./backend-modules.dot) · vector: [`backend-modules.svg`](./backend-modules.svg)

## What it shows

The real ES-module `import` statements between the files of the analysis engine, plus who uses the engine from outside. Every arrow points from the importing file to the imported one, and its label lists the imported symbols. Lines of code are in brackets.

- **Consumers** (top): the web app (`src/main.js`), the CLI (`scripts/climbs.js`) and the tests go through the public API in `index.js`. The UI and poster modules also import a few helpers directly (`grades.js`, `stats.steepestWindow`, `profile.indexAtKm`, `analyze.DEFAULT_OPTIONS`).
- **`index.js`** re-exports all ten modules. This is drawn as one bold arrow into the "modules" box instead of nine separate arrows.
- **Tier 1:** `analyze.js` orchestrates the pipeline. `strategy.js` turns an `Analysis` and a SUB target into a race plan; it imports only `profile.indexAtKm`. `dem.js` is the only module that does I/O (an async network call), so it is drawn dashed and blue.
- **Tier 2:** the algorithms, `profile.js`, `segments.js` and `waypoints.js`.
- **Leaf modules** import nothing: `stats.js`, `gpx.js`, `geo.js`, `grades.js`.

There are no circular dependencies, and the leaf modules can be tested in isolation.

## Why this diagram type

A **Graphviz dependency graph** is the natural fit for "who imports whom". A C4 component diagram would add notation without adding information for nine files in one process. A Mermaid flowchart cannot route edges into a cluster (`lhead`), which is what keeps the `index.js` re-exports to a single arrow.

## Design decisions

- **Vertical tiers** follow the dependency depth: consumers → facade → orchestration → algorithms → leaves.
- **Colours** match the other backend diagrams: yellow = entry point, blue = external I/O, green = geometry/profile, orange = segmentation, purple = statistics, grey = parsing and helpers.
- The UI's direct imports are collapsed into one dashed arrow, with the details written inside the consumer box. That keeps the graph readable.

## Assumptions

Generated from the `import` lines in `src/core/*.js`, `src/ui/*.js`, `src/poster/*.js`, `scripts/` and `tests/` at the time of writing. Re-check it if imports change.
