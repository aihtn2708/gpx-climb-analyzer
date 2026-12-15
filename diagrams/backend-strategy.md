# Race strategy — overview

![Race strategy](./backend-strategy.png)

Source: [`backend-strategy.dot`](./backend-strategy.dot) · vector: [`backend-strategy.svg`](./backend-strategy.svg)

A deliberately minimal view of `src/core/strategy.js`. Details such as formulas, parameters and Prenn numbers are in the README's [Race strategy](../README.md#race-strategy-sub-target) section.

1. **Bins**: 100 m stretches, each weighted by gradient cost and fatigue (code steps 1–2, including aid-station stops).
2. **Solve flat-equivalent pace**: (target − stops) / Σ weight (step 3).
3. **Time function**: one `movingAt` / `elapsedAt` that all outputs use (step 4), producing legs, climbs, splits and the summary (steps 5–8).
4. **Advice**: rule-based tips from those numbers (`adviseRace`).

The UI panel, the CLI and the tests all call the same `planRace`.

Colours: blue = input, pink = `planRace`, orange = `adviseRace`, grey = consumers.
