# Backend modules

![Backend modules](./backend-modules.png)

Source: [`backend-modules.dot`](./backend-modules.dot) · vector: [`backend-modules.svg`](./backend-modules.svg)

The import graph of `src/core`, where each arrow means "imports". Consumers go through `index.js`, which re-exports every module. `analyze.js` orchestrates; `strategy.js` and `dem.js` only need `profile.js`; `stats.js`, `geo.js`, `gpx.js` and `grades.js` import nothing. There are no circular dependencies.

Style: lean (names only, Prenn counts where useful). Colours mark the role: blue = input/output, green = profile, orange = segmentation, purple = statistics, pink = strategy, yellow = entry point / example, grey = other.
