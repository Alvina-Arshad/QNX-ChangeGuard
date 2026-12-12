# Demo video script (2:45)

**Story:** ChangeGuard predicts the impact of an SLM change, tests its own prediction on real QNX, finds it was
wrong, corrects itself in the open, and then checks the correction on a configuration it has never seen.

## Before recording

1. Start the app with the real evidence already imported (it is, in the running instance):
   `source .venv/bin/activate && changeguard serve`, then open http://127.0.0.1:8000.
2. Chrome window 1440×900, zoom 100 %, **Hybrid** theme (the default), sidebar expanded.
   Hide bookmarks and other tabs. Close notifications.
3. Optional QNX footage (on the Windows laptop): a terminal running
   `qnx/scripts/run_experiments.sh E9b` and the VirtualBox VM window. Record 10 seconds of it.
4. Press ⌘K → *Show welcome screen* so the recording starts on the welcome page.

Speak calmly; the narration is about 380 words, which fits 2:45 at a normal pace.

| # | Time | Screen | Click | What viewers see | Narration |
|---|---|---|---|---|---|
| 1 | 0:00–0:15 (15 s) | Welcome | nothing | Headline *Know the impact. Before you deploy.* | "On QNX, the System Launch and Monitor restarts services along their dependencies. Change one attribute in the SLM XML and restarting a logger can take down an alarm path. ChangeGuard shows you that before you deploy." |
| 2 | 0:15–0:35 (20 s) | Overview | **Start guided demo** | *Restart impact has increased*, the summary and the baseline-vs-updated chart | "Here are five synthetic medical-equipment services and a proposed update. ChangeGuard says the update increases restart impact: restarting the logger now certainly stops two services instead of none." |
| 3 | 0:35–0:55 (20 s) | Configuration review | **cg_alert** in the component list, then **XML** toggle | *Why this change matters*, the changed `depend` line highlighted | "The cause is two dependencies changed from stateless to session. Every change is explained from the documented SLM semantics, down to the XML line." |
| 4 | 0:55–1:15 (20 s) | Service architecture | node **cg_logger**, then **Simulate restart** | The propagation path animates; solid = session, dashed = stateless | "Solid edges are session dependencies, dashed are stateless. The highlighted path is the reason each service is affected. Some outcomes are only *possible*, because the documentation leaves them open." |
| 5 | 1:15–1:30 (15 s) | *QNX footage* (or Runtime validation → **Predicted vs observed**) | — | The experiment script on the Windows host / VM | "So I test them. These are native C services built with qcc, running under their own isolated slm instance on a QNX 8.0 target. Each run records process IDs, events and the configuration fingerprint." |
| 6 | 1:30–1:55 (25 s) | Runtime validation → **Experimental findings** → **E2** | Model switch **Original v1** | E2 flagged: 4 unexpected per run, raw evidence | "My original model said that `restart -s` leaves stateless dependents running. On QNX, in all three runs, they restarted. ChangeGuard flagged its own prediction as wrong. I kept that version, so the discrepancy stays reproducible, and refined the model only as far as the evidence goes." |
| 7 | 1:55–2:15 (20 s) | Runtime validation → **Experiment matrix**, *Model evolution* card | — | v1 → v2 → v3 table; development vs holdout | "Thirty runs on three configurations found a second case, `stop -s`, and produced model v3. Because v3 was built from those runs, I froze its predictions and tested it on a robot-cell configuration it had never seen." |
| 8 | 2:15–2:25 (10 s) | Same card, **Holdout** row / the E9 conditions | — | Holdout results | *HOLDOUT narration: write from the real result. Example if consistent:* "Twelve holdout runs: its firm predictions held, and the conditional ones are shown separately, not counted as correct." *If contradicted:* "The holdout contradicted v3 here, and ChangeGuard shows exactly where." |
| 9 | 2:25–2:37 (12 s) | Engineering assistant | suggested question *Why is cg_display affected when cg_logger restarts?* | Cited answer with the dependency-path diagram | "The assistant is rule-based. It draws the path and cites the QNX docs, the configuration and the experiments. An LLM is optional and needs explicit consent." |
| 10 | 2:37–2:45 (8 s) | Tests & reports → *Quality gates & CI* | — | GitHub Actions snippet | "And the same engine runs in CI, so a risky SLM change fails the pull request. ChangeGuard: predict, validate, explain." |

## Rules for the recording

- Do not say the results prove production safety, real-time behaviour, or a QNX bug. Say "on this target and
  these configurations".
- Do not say the AI found the discrepancies. The experiments did.
- Do not show the terminal history, SSH keys, IP addresses other than the VM's host-only address, or your
  Windows username if you can avoid it.

## If you are over time

Cut scene 3 to 12 s (skip the XML toggle), then drop scene 9.
