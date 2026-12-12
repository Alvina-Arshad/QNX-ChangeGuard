# Screenshot guide

All screenshots are in [`docs/images/`](../docs/images). They were taken from the running application with
real API data (no mock-ups), in the **Hybrid** theme, at a 1440×900 browser window, normal zoom, 2× pixel
density, and resized to 1920 px wide. They contain no credentials or personal data.

| # | File | Screen | What it shows | Devpost gallery order |
|---|---|---|---|---|
| 1 | `01-overview.png` | Overview | Result *Restart impact has increased*, four-metric summary, restart-impact chart, review checklist | 1 (cover image) |
| 2 | `02-configuration-review.png` | Configuration review | Component list, change significance, *why it matters*, side-by-side XML | 2 |
| 3 | `03-service-architecture.png` | Service architecture | Dependency graph with a simulated `restart cg_logger`, session vs stateless edges | 3 |
| 4 | `04-impact-simulator.png` | Impact simulator | Certain vs possible sets, assumptions, what-if edit | 4 |
| 5 | `05-experiment-matrix.png` | Runtime validation → Experiment matrix | Recorded predictions vs real QNX runs per condition | 5 |
| 6 | `06-model-evolution.png` | Experiment matrix → Model evolution | v1 → v2 → v3 counts, development vs holdout | 6 |
| 7 | `07-experimental-findings.png` | Runtime validation → Experimental findings | The E2 / E6b discrepancies, revised model, limitations | 7 |
| 8 | `08-predicted-vs-observed.png` | Runtime validation → Predicted vs observed | Per-component verdicts with PIDs and the event timeline | 8 |
| 9 | `09-engineering-assistant.png` | Engineering assistant | Rule-based cited answer with a dependency-path diagram | 9 |
| 10 | `10-tests-and-reports.png` | Tests & reports | Scenarios, quality gates, CI snippet | 10 |
| — | `00-welcome.png` | Welcome | Onboarding screen | optional |
| — | *(codelab)* | Published codelab | Taken after GitHub Pages is live | optional |

Screenshots 05, 06 and 07 are retaken after the holdout runs are imported, so they show the final state.

## Retaking a screenshot

1. `changeguard serve`, then open http://127.0.0.1:8000 in Chrome.
2. Set the window to 1440×900 (or use DevTools device mode), zoom 100 %, theme **Hybrid**.
3. Click **Start guided demo** (or *Load demonstration pair* on Service architecture) so the demo
   configurations are loaded.
4. Navigate to the screen and use the browser's screenshot tool (DevTools → ⌘⇧P → *Capture screenshot*).
