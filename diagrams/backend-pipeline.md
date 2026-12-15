# Pipeline — data at each step

![Pipeline — data at each step](./backend-pipeline.png)

Source: [`backend-pipeline.dot`](./backend-pipeline.dot) · vector: [`backend-pipeline.svg`](./backend-pipeline.svg)

What the data is after each stage, with counts from the Prenn 55K sample: 18,101 GPX points → 18,061 track points → 5,236 grid points → 49 turning points → 24 candidate climbs → 12 climbs and 12 descents, plus 6 checkpoints.

Sub-diagram: [Follow one climb](./backend-pipeline-example.md).

Style: lean (names only, Prenn counts where useful). Colours mark the role: blue = input/output, green = profile, orange = segmentation, purple = statistics, pink = strategy, yellow = entry point / example, grey = other.
