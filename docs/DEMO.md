# Demonstration script (target length 2:45)

**Setup before recording:**

```sh
source .venv/bin/activate
cd frontend && npm run build && cd ..
CHANGEGUARD_DB=/tmp/cg-demo.db changeguard serve
```

Use a fresh database, a 1440×900 browser window, and start on http://127.0.0.1:8000.

Import the real bundles from `evidence/*.json` (Runtime validation → Import) before recording, so the
Verify scene shows the Experimental findings tab. Never show bundles that did not come from a QNX target.

| Time | Scene | Action | Narration (suggested) |
|---|---|---|---|
| 0:00–0:15 | Problem | Welcome screen | "On QNX, SLM restarts services along their dependencies. A one-word edit in the SLM XML can make restarting a logger take down an alarm path. ChangeGuard reviews that before you deploy." |
| 0:15–0:35 | Predict | Click **Start guided demo**. On the **Overview**, point at *Restart impact has increased*, the comparison chart and the `impact-increase` gate | "Five synthetic medical-equipment services. The update fails review: restarting `cg_logger` now certainly stops two components instead of none." |
| 0:35–0:55 | Explain the change | **Configuration review**: click `cg_alert` in the component list; show *Why this change matters*, then toggle to the XML view | "Two dependencies moved from stateless to session. Each change is explained from the documented SLM semantics." |
| 0:55–1:20 | Dependency graph | **Service architecture**: select `cg_logger`, click *Simulate restart*, then switch to *Baseline* | "Solid edges are session, dashed are stateless. The pink path is the reason each component is affected." |
| 1:20–1:35 | What-if | **Impact simulator**: add the edit `cg_alert → cg_logger` set to stateless | "Hypothetical edits run on a copy, so you can find the minimal fix." |
| 1:35–1:55 | Honest uncertainty | **Runtime validation → Uncertainty explorer** | "The docs don't settle everything. Does a plain restart stop stateless dependents? What is the default state? ChangeGuard marks these as conditional and doesn't guess." |
| 1:55–2:20 | Verify and learn | **Runtime validation → Experimental findings** (real E1/E2 evidence is in `evidence/`) | "This is real QNX 8.0: native C services under an isolated slm instance. The original model said `restart -s cg_logger` leaves stateless dependents running. In three runs QNX restarted all four. ChangeGuard flagged its own prediction as wrong, kept that version reproducible, and revised only this case, scoped to one configuration on one target. An engineering discovery, not a QNX bug report." Optional: flip **Original v1 / v2 / Current v3** on the E2 run, or open **Experiment matrix** → *Model evolution* to show v1 → v2 → v3 and the holdout. Full script: `submission/DEMO_VIDEO_SCRIPT.md`. |
| 2:20–2:35 | Explain | **Engineering assistant**: click *Why is cg_display affected when cg_logger restarts?* | "Answers are rule-based, draw the dependency path and cite the QNX documentation, configuration lines and experiments. An LLM is optional and needs explicit consent." |
| 2:35–2:45 | Prevent | **Tests & reports**: *Quality gates & CI* (GitHub Actions snippet), then the *Engineering report* preview | "The same engine runs as a CLI and a GitHub Action, so risky SLM changes are caught in the pull request." |

| 2:45–2:55 *(optional)* | Breadth | ⌘K → *Open an industry example* → **Automotive** | "The same review on an automotive cockpit: lane keeping now stops whenever infotainment restarts. Medical and robotics examples are one click away too, all synthetic." |

**Backup if time is short:** drop the optional breadth scene, then the impact simulator scene (15 s).

**Things not to claim on camera:**

- that a runtime result exists, unless it was actually captured
- that one experiment proves production safety or real-time behaviour
- that the LLM produced the findings: it can only rephrase them
