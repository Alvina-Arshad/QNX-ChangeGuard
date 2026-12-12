# Demo video: recording script (2:45)

**Story in one sentence:** ChangeGuard predicts what an SLM change will take down, tests its own prediction on
real QNX, catches itself being wrong, corrects itself in the open, and proves the correction on a configuration it
has never seen.

## Before recording (5 minutes)

1. The app is running at http://127.0.0.1:8000 with all 42 runs imported. If you restart it, use the same
   database (the default), or import `evidence/*.json` again under **Runtime validation → Import evidence bundle**.
2. Chrome, window 1440×900, zoom 100 %, **Hybrid** theme (the default), sidebar expanded. Hide the bookmarks bar,
   close other tabs, and turn on Do Not Disturb.
3. Press ⌘K, type `welcome`, and press Enter so the recording starts on the welcome screen.
4. Optional QNX footage (Windows laptop, record about 10 seconds): the QNX VM window next to Git Bash running
   `qnx/scripts/run_experiments.sh E9b`, ending on the `exit=0` summary. Crop out your username and the prompt
   path if you can.
5. Recorder: macOS ⌘⇧5 (record the selected window) or OBS. Microphone close, quiet room.

Narration is about 400 words, which fits 2:45 at a calm pace. Each scene lists what to show, what to click,
what viewers should see, and what to say.

| # | Time | Screen | Click | Viewers see | Say |
|---|---|---|---|---|---|
| 1 | 0:00–0:15 | Welcome | nothing | *Know the impact. Before you deploy.* | "On QNX, the System Launch and Monitor restarts services along their dependencies. Change one attribute in the SLM XML, and restarting a logger can take down an alarm path. ChangeGuard shows you that before you deploy." |
| 2 | 0:15–0:33 | Overview | **Start guided demo** | *Restart impact has increased*, the summary, the baseline-vs-updated chart | "Here are five synthetic medical-equipment services and a proposed update. The verdict: restarting the logger now certainly stops two services instead of none." |
| 3 | 0:33–0:50 | Configuration review | **Next** (guided demo), or **cg_alert** in the list | *high significance · modified depend.state*, stateless → session, *Why this change matters* | "Here's why. Two dependencies changed from stateless to session. Every change is explained from the documented SLM semantics, down to the line." |
| 4 | 0:50–1:08 | Service architecture | node **cg_logger** → **Simulate restart** | The pink propagation path; solid = session, dashed = stateless; *will stop* / *may stop* | "Solid edges are session, dashed are stateless. The highlighted path is why each service goes down. Some outcomes are only *possible*, because the QNX documentation doesn't settle what `-s` does to stateless dependents." |
| 5 | 1:08–1:20 | Impact simulator | add an edit `cg_alert → cg_logger` = **stateless** | Before/after counts change; the edit is marked hypothetical | "What-if edits run on a copy, so you can find the smallest fix before touching the real file." |
| 6 | 1:20–1:35 | *QNX footage*, or Runtime validation → **Predicted vs observed** | — | The experiment script on the Windows host and VM, or the provenance panel with PIDs | "So I tested it on a real QNX 8.0 target: native C services built with qcc, running under their own isolated slm instance. Every run records process IDs, lifecycle events and the configuration fingerprint." |
| 7 | 1:35–1:58 | Runtime validation → **Experimental findings** (E2 card) | — | *The original model said "restart -s cg_logger" leaves stateless dependents running. QNX restarted them.* Original v1: 3/3 runs wrong | "My original model said `restart -s` leaves stateless dependents running. In all three runs, QNX restarted them. ChangeGuard flagged its own prediction as wrong. I kept that version, so the mistake stays reproducible, and refined the model only as far as the evidence goes. Later, `stop -s` contradicted the model once more, and that gave us version three." |
| 8 | 1:58–2:20 | **Experiment matrix** → scroll to *Model evolution* | — | The v1 / v2 / v3 table: development vs holdout | "A model built from its own data will always look good, so I froze version three's predictions and tested it on a robot-cell configuration it had never seen. Twelve holdout runs: no wrong firm prediction. Version two would have been wrong six times, the original twelve. The cases it leaves as *possible* are counted separately, never as correct." |
| 9 | 2:20–2:32 | Engineering assistant | suggested question *Why is cg_display affected when cg_logger restarts?* | A cited answer with the path diagram, labelled *rule-based* | "The assistant is rule-based. It draws the path and cites the QNX docs, the configuration lines and the experiments. An LLM is optional and needs explicit consent." |
| 10 | 2:32–2:45 | Tests & reports → *Quality gates & CI* | — | The GitHub Actions snippet, gate results | "The same engine runs as a CLI and a GitHub Action, so a risky SLM change fails the pull request in automotive, medical or robotics teams. ChangeGuard: predict, validate, explain." |

## Rules while recording

- Say "on this target and these configurations". Never say the results prove production safety or real-time
  behaviour, or that you found a QNX bug.
- Don't say the AI found the discrepancies. The experiments did.
- Don't show SSH keys, passwords or your full terminal history.

## If you run long

1. Shorten scene 5 to 6 s, or drop it.
2. In scene 3, skip clicking around and just let the guided demo's **Next** show the review.
3. Drop scene 9 last.

After recording, check the length is **under 3:00** before uploading.
