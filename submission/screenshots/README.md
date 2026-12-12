# Devpost screenshots

All images are PNG, 2400×1600 (3:2), under 1 MB each. They were captured on 2026-12-12 from the running
application, in the Hybrid theme at a 1440×960 browser window, with real API data and the 42 real QNX runs. No
mock-ups. `00-cover.png` is a composed cover built from the real Service architecture screen. Nothing shows
credentials or personal data.

**Upload in this order.** Devpost uses the first image as the thumbnail.

| Order | File | Shows |
|---|---|---|
| 1 | `00-cover.png` | Cover: title, 42 real QNX runs, v1→v3, 0 wrong firm predictions on the holdout |
| 2 | `01-overview.png` | Overview: *Restart impact has increased*, summary, baseline vs updated chart |
| 3 | `02-configuration-review.png` | Configuration review: `cg_alert` depend stateless → session, *Why this change matters* |
| 4 | `03-service-architecture.png` | Dependency graph with a simulated `restart cg_logger` and its propagation path |
| 5 | `04-impact-simulator.png` | Impact simulator: certain vs possible, assumptions, what-if edits |
| 6 | `07-discrepancy-e2.png` | Experimental findings: the original model was wrong about `restart -s` (E2) |
| 7 | `06-model-evolution.png` | Model evolution v1 → v2 → v3, development vs holdout counts |
| 8 | `08-holdout-e9d.png` | Holdout E9d (`stop -s`, unseen robot cell): v1 and v2 contradicted, v3 consistent |
| 9 | `05-experiment-matrix.png` | Comparison matrix: what QNX did per component, 3/3 repeats |
| 10 | `09-predicted-vs-observed.png` | Evidence provenance: target `uname`, config SHA-256, PIDs before → after |
| 11 | `10-engineering-assistant.png` | Rule-based assistant answer with dependency-path diagram and sources |
| 12 | `11-tests-and-quality-gates.png` | Test scenarios and CI quality gates |
| 13 | `12-codelab.png` | The published codelab on GitHub Pages |

The strongest 10, if you want fewer: 1–8, 10 and 13.

The YouTube thumbnail is `../youtube-thumbnail.png` (1920×1080).
