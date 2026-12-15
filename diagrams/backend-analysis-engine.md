# Backend — analysis engine

![Backend — analysis engine](./backend-analysis-engine.png)

Source: [`backend-analysis-engine.dot`](./backend-analysis-engine.dot) · vector: [`backend-analysis-engine.svg`](./backend-analysis-engine.svg)

The whole `analyze()` pipeline in eight boxes: the GPX is parsed, optionally re-elevated from a DEM, turned into a smoothed 10 m profile, segmented into climbs and descents, measured and ranked, with checkpoints snapped onto the course, giving the `Analysis` object.

Detail: [Segmentation](./backend-segmentation.md) · [Pipeline (data)](./backend-pipeline.md) · README [Algorithms](../README.md#algorithms-step-by-step).

Style: lean (names only, Prenn counts where useful). Colours mark the role: blue = input/output, green = profile, orange = segmentation, purple = statistics, pink = strategy, yellow = entry point / example, grey = other.
