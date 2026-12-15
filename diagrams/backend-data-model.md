# Data model

![Data model](./backend-data-model.png)

Source: [`backend-data-model.dot`](./backend-data-model.dot) · vector: [`backend-data-model.svg`](./backend-data-model.svg)

A lean entity-relationship diagram in crow's-foot notation. `Analysis` has one `Profile` (whose rows are `GridPoint`s, one per 10 m), zero or more `Segment`s (climbs and descents) and `Checkpoint`s. Each segment has 0–3 steepest `Window`s. Segments and windows point at grid rows by index (`i0`, `i1`). PK/FK are logical keys, because JavaScript objects have no ids. The full field list is in `src/core/stats.js` and `src/core/analyze.js`.

Style: lean (names only, Prenn counts where useful). Colours mark the role: blue = input/output, green = profile, orange = segmentation, purple = statistics, pink = strategy, yellow = entry point / example, grey = other.
