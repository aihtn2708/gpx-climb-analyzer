# Segmentation (sub-diagram)

![Segmentation (sub-diagram)](./backend-segmentation.png)

Source: [`backend-segmentation.dot`](./backend-segmentation.dot) · vector: [`backend-segmentation.svg`](./backend-segmentation.svg)

The "Segmentation" and "Stats + rank" boxes of the engine diagram, opened up: turning points with 10 m hysteresis → merge across small dips → trim flat ends (< 2 %) → stats per segment → keep (gain ≥ 50 m, avg ≥ 3 %) and rank by FIETS. The same steps run on the negated profile for descents. These are steps 3–7 in the README.

Style: lean (names only, Prenn counts where useful). Colours mark the role: blue = input/output, green = profile, orange = segmentation, purple = statistics, pink = strategy, yellow = entry point / example, grey = other.
