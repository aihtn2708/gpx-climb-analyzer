# Race strategy — architecture of `planRace()`

![Race strategy architecture](./backend-strategy.png)

Source: [`backend-strategy.dot`](./backend-strategy.dot) · vector: [`backend-strategy.svg`](./backend-strategy.svg)

## What it shows

How `src/core/strategy.js` turns a SUB target into a race plan. The numbers come from the Prenn 55K sample with a sub 9:00 target and default options.

1. **Inputs**: the `Analysis` from `analyze()` (smoothed profile, checkpoints, detected climbs and descents) and the strategy options.
2. **Steps 1–2**: 100 m bins weighted by grade (Minetti energy cost, floored on descents by technicality) and by fatigue. Separately, aid stations add stop time.
3. **Step 3**: the closed-form solve, *p* = (target − stops) / Σ weight = 7:54/km.
4. **Step 4**: the single time function, `movingAt` / `elapsedAt`, used by every output.
5. **Steps 5–8**: legs, climbs/descents, splits and summary, all aggregated from that one function.
6. **`adviseRace`**: rule-based tips computed from the plan and attached as `plan.advice`.
7. **Consumers**: the UI panel, the CLI and the tests, which all call the same function.

## Why this diagram type

A **Graphviz flow with clusters**, in the same style as the other backend diagrams. The strategy is a single in-process pipeline, so the important things to show are the order of the steps, the one place where the target becomes a pace, and the fan-out from one time function. A sequence or C4 diagram would show neither.

## Design decisions

- Step numbers match the `// 1.` … `// 8.` comments in the source, and the outputs are kept in code order.
- Pink = `planRace`, orange = `adviseRace`, blue = data objects, yellow = options, grey = consumers. These match the palette of the other diagrams, where `strategy.js` is pink.
- Advice is drawn as a stage between the computed numbers and the final `Plan`, because in the code `plan.advice = adviseRace(analysis, plan)` runs last.

## Assumptions

Counts come from Node 22 on the bundled sample with default options. The timing (≈ 0.5 ms per plan) was measured on the same machine.
