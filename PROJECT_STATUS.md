# Project status

Last updated: **2026-12-12**. Submission deadline: 2026-12-15 20:00 CET.

## Summary

The host application is complete and verified on macOS (Apple M1): analysis engine, API, dashboard,
CLI, GitHub Action, reports and assistant. The QNX runtime part (native services, isolated SLM
experiment, evidence import, validation) has produced **real runtime evidence**: all ten core conditions
(E1–E6d) ran 3 times each on a QNX 8.0 virtual target (30 runs), plus 12 holdout runs (E9a–E9d): 42 runs on four
configurations. E3–E6 and E9 ran after their predictions had been recorded and pushed. Only the optional E7 and E8
have not been run.

**E3–E6 results (2026-12-12, 24 runs, all exit 0, all repeatable 3/3).** One rule describes all 30 runs on
this target: session edges are always followed; without `-s` a stateless edge is not followed; with `-s` it is
followed like a session edge, for `stop` and `restart` alike; and `stop` affects the same components as the
matching `restart`. The independent control was never touched. Model v2 is consistent with every restart
condition (E1–E5b) and with plain `stop` (E6a, E6c). It is **contradicted by `stop -s`** (E6b, E6d): the stateless
dependents were stopped where v2 predicted them unaffected. Under the decision rules fixed before the runs, this
triggers model v3 (`stop -s` stateless dependents *possible*), which is **implemented and current** (2026-12-12).
v1 and v2 stay selectable. v3's predictions for the unseen holdout configuration `holdout.xml` (E9a–E9d) were
recorded before any run; holdout results: <!-- HOLDOUT-STATUS -->12 runs (E9a–E9d, 2026-12-12 15:16 UTC, revision 5aba135), all exit 0 and
repeatable; v3 72 firm predictions correct, 0 wrong, 24 conditional; v2 6 wrong, v1 12 wrong; R1 96/96<!-- /HOLDOUT-STATUS -->. The Experimental findings view shows E6b and E6d
as explained by v3, with v1 and v2 also contradicted. Details: docs/EXPERIMENTAL_FINDINGS.md.

**Model refined from evidence (2026-12-12).** E2 contradicted the original prediction model (v1) for
`restart -s`. Model v2 is now the default: with `restart -s`, stateless dependents are *possible*
(question Q-STATELESS-WITH-S), not certainly unaffected. v1 stays selectable everywhere (API `model=1`,
CLI `--model 1`, Evidence switch), so the original discrepancy remains reproducible from the unchanged
bundles. `stop -s` is deliberately not changed (no `stop -s` evidence; flagged Q-STATELESS-STOP-S,
planned as E6b/E6d). The **Experimental findings** tab in Runtime validation shows documented semantics,
the v1 prediction, the observed PIDs and lifecycle events, the v2 prediction, both model versions, the raw
`slmctl` output and the limitations. This is an engineering discovery about our model, not a reported QNX defect.

**Experiment programme (2026-12-12), E1–E6d run.**

- **Plan** (`qnx/experiments/plan.tsv`), renumbered:
  - E3/E4: updated.xml, `restart` / `restart -s cg_logger`
  - E5a/E5b: new `mixed.xml`, `restart` / `restart -s cg_hub`. Direct and transitive session chains, direct
    stateless, session→stateless and stateless→session chains, and an independent control
  - E6a–E6d: `stop` / `stop -s` on baseline and mixed, the counterparts of E1, E2, E5a and E5b
  - optional E7 (default depend state) and E8 (stop wording)
- **Recorded predictions:** `changeguard experiments preregister` wrote every model version's prediction
  for every condition to `qnx/experiments/predictions.json` before the runs. The file is append-only; E1 and E2 are
  marked `recorded_after_runs`.
- **Experiment matrix:** a new tab in Runtime validation (`GET /api/experiments`, `changeguard experiments matrix`).
  It shows observations per condition and component with repeatability, pairwise comparisons, observed
  propagation, event timelines and recovery times. A condition without evidence shows only its recorded prediction.
- **Research report:** `docs/EXPERIMENTAL_FINDINGS.md`, with research questions, hypotheses, fixed decision rules,
  a holdout plan and threats to validity.
- **Codelab:** Part 6.
- **Scripts:**
  - `run_experiments.sh` accepts group ids (`E5`, `E6`), checks ids before building, prints a per-run
    summary and passes the ChangeGuard revision to the target.
  - The runner no longer lets `ssh` consume the plan from stdin. That bug made the first `E1 E2` invocation
    run only E1.
  - `cg_experiment.sh` also records the QNX release and machine and the slm build (`use -i`: build id, date,
    version, tag id, package), and allowlists the mixed.xml components.
  - The importer maps `slmctl` lines by the component name in their first column. Re-importing the 6 raw
    runs gives identical mappings.

E1 (`restart cg_logger`, no `-s`, baseline.xml, config sha256 `71e62054e80d…`) was run **3 times** on
2026-12-11 (22:55 UTC) on a QNX Toolkit VirtualBox target (QNX 8.0.0 x86_64, SDP 8.0 Build 141, Windows 11 host).
All three runs: `slmctl … restart cg_logger` exited 0, `cg_logger` got a new PID, and `cg_sensor`, `cg_processor`,
`cg_alert` and `cg_display` **kept their PIDs**. (Sensor, processor and alert depend on the logger directly through
`state="stateless"` edges; display depends statelessly on processor and alert.) ChangeGuard rates every run
*consistent*: 1 confirmed, 4 *resolved: unaffected*. Q-STATELESS-NO-S is therefore observed as *does not propagate*
for this configuration on this target. The services did notice the restart at application level: each logged
`LOGGER_LOST errno=9` and reconnected, which is the behaviour a stateless dependency asks the client to handle.
E2 (`restart -s cg_logger`, same configuration) was run **3 times** on 2026-12-12 (12:10 UTC) on the same
target, and contradicted the static model. All three runs: `slmctl … restart -s cg_logger` exited 0, and **all five**
components got new PIDs. Within about 20 ms of the command, SIGTERM reached `cg_logger`, `cg_alert`, `cg_display` and
`cg_processor`; `cg_sensor` was stopped about 100 ms later, after the new `cg_logger` had started; then sensor,
processor, alert and display started in dependency order (last start about 0.45 s after the command). ChangeGuard
rates every E2 run *DISCREPANCIES* under model v1: 1 confirmed, 4 *unexpected* (predicted unaffected, observed restarted).
Taken together, E1 and E2 show the opposite of the model's reading of `-s` for this configuration on this target:
without `-s` the stateless dependents were left running; with `-s` they were restarted. These verdicts are
against the original model (v1), which is preserved; model v2 (2026-12-12) treats restart -s stateless
dependents as *possible* (see docs/EXPERIMENTS.md, Experimental finding).

## Milestones

| # | Milestone | Status |
|---|---|---|
| M0 | Environment, scaffold, CI skeleton | ✅ done |
| M1 | Secure SLM parser and semantic diff | ✅ done, tested |
| M2 | Dependency graph and restart-impact prediction (certain/possible, both `-s` modes) | ✅ done, tested |
| M3 | CLI and GitHub Action with configurable gates | ✅ done, tested locally; action simulated from a non-editable install (not yet run on GitHub) |
| M4 | Native QNX services, isolated SLM experiment, host driver | ✅ compiled with qcc and run on QNX 8.0 (Toolkit VirtualBox target, Windows host): E1 × 3, E2 × 3. E3–E6d × 3 each (24 runs) including the 7 mixed.xml services, built with qcc on the Windows host. E7, E8 not run |
| M5 | Evidence import and prediction validation | ✅ done; tested with synthetic bundles and with 42 real bundles (all imported with 0 warnings; 12 are the E9 holdout, consistent with v3). Model v2 consistent with 24 runs and contradicted by 6 (`stop -s`: E6b, E6d); v1 contradicted by 15 (every `-s` condition). Shown in the Experiment matrix and Experimental findings views |
| M6 | FastAPI backend (25 documented operations in OpenAPI) | ✅ done, tested |
| M7 | Dashboard, redesigned: welcome + 7 workspace screens, 4 themes, command palette, guided demo | ✅ done, tested, verified in Chrome (light, dark, hybrid; 390–1920 px) |
| M8 | Deterministic assistant, optional LLM | ✅ deterministic path tested; **LLM path tested only with a fake client** |
| M9 | Reports and documentation | ✅ done |

## Verified results (2026-12-11, actual output, after the audit)

| Check | Result |
|---|---|
| **Final (2026-12-12, commit `a4de14b`)**: backend `pytest -q`, frontend `npm test`, `tsc -b`, build, CI, clean clone | backend **163 passed**, frontend **34 passed**, type check clean, build OK; GitHub Actions 3/3 jobs passed on PR #2; fresh clone + `sh scripts/setup.sh` exit 0 with the same counts; all 42 bundles consistent with model v3. Full record: `submission/FINAL_TEST_RESULTS.md` |
| **Public demo mode (2026-12-12)**: opt-in `CHANGEGUARD_PUBLIC=1`, Dockerfile, render.yaml | backend **169 passed**, frontend **35 passed**, build OK; Docker image built and run locally: 42 bundles preloaded, evidence import 403, unknown Host 400, all 8 screens load without errors. Hosted deployment: see docs/PUBLIC_DEMO.md |
| Backend `pytest -q` (Python 3.11.8, project venv), 2026-12-12, after importing E3–E6 | **159 passed**, including the real E1–E6 matrix (every observed component, per condition), every hypothesis H1–H6 against the real evidence, and the findings marking `stop -s` as open. Before the import: 157 passed (15 new in `test_experiments.py`: plan matches the requested conditions and is deployable by the scripts as written, mixed.xml chains, mixed predictions under v1 and v2, recorded predictions reproduce exactly and are never rewritten, late recording marked, matrix with real E1/E2 bundles, nothing observed without evidence, mixed-chain classification, synthetic and unplanned runs excluded, raw re-import gives identical component mapping, API, CLI), 1 third-party deprecation warning |
| Clean checkout (only the files Git would commit, copied to an empty folder) + `sh scripts/setup.sh` with Python 3.13.7 and Node 22 | install, **127 backend tests passed**, 21 frontend tests passed (the 2 newest tests were added after the copy), production build, CLI smoke check: **exit 0** |
| Frontend `npm test` (Vitest, jsdom), 2026-12-12, re-run after the E3–E6 import | **30 passed** (3 files): Experiment matrix (observed cells only for conditions with evidence, recorded predictions and "Runtime validation pending" otherwise, v1 switch recolours E2 as unexpected without changing observations), Experimental findings view (empty state and real E1/E2 data), pages render only API data, welcome, Overview headline/summary/checklist from a real analysis fixture with a single configuration selector, Overview drawers (gates, changes, history), review checklist (≤ 3 items), advisory status, industry examples, pending states, offline error, redirects, themes, density, command palette |
| Frontend `npm run build` (`tsc -b` + Vite 8) | succeeded |
| Interaction check (headless Chrome, production build, live API; re-run after the layout revision) | **23/23**: welcome, guided demo (7 steps), palette, shortcuts, what-if, sidebar, theme persistence, assistant (rule-based label, diagram, sources), all **14** scenarios pass, pair dialog, medical/automotive industry examples opened from the dialog and the palette, robotics pair **uploaded through the file inputs**, e-stop priority change shown in the review, node selection in the architecture canvas, HTML and Markdown report downloads (200), synthetic and malformed evidence bundles **rejected** with "Runtime validation pending" still shown, assistant quotes the cited `<SLM:depend>` lines |
| Frontend vs backend numbers | Overview "Services" and "Certain restart impact" equal the values computed from `POST /api/analyze` for the medical and automotive pairs (checked by script) |
| Browser sweep | After the layout revision: 13 views × hybrid/light/dark × 1280×720, 1366×768, 1440×900, 1920×1080 (156 page loads): no page errors, no horizontal overflow, no clipped or spilled text. Every screen fits the viewport except the Overview, which scrolls naturally by 132 px at 1366×768 and 180 px at 1280×720 (by design: spacing is preferred over cramming) |
| Composite GitHub Action, simulated locally | non-editable `pip install backend` into a fresh venv, then the action's review script on the automotive example: exit 1 (gate failed, as intended), job summary written |
| Security | `npm audit`: 0 vulnerabilities. OSV query for all 34 installed Python packages: only `setuptools 69.1.0` (build tool) affected → build requirement raised to `>=78.1.1`, venv upgraded. Unused `python-multipart` dependency removed. Report HTML escaping verified with hostile component names. Foreign `Host` header → 400; body over 16 MiB → 413 |
| `qnx/services/*.c` | type-checked with host clang `-Wall -Wextra -Wpedantic` against hand-written stubs of the documented QNX signatures (`name_attach`, `MsgReceive`, …): clean. `cg_ts.c` built and run on the host. **Not built with qcc** |
| `qnx/scripts/*.sh` | `sh -n` / `bash -n` clean; reviewed by hand. ShellCheck was not run (installing it was not permitted in this session) |

### Defects found during verification and fixed

Technical and readiness audit (2026-12-11):
- **Install blocker:** `backend/pyproject.toml` pointed `readme` at `../README.md`. Current setuptools refuses
  files outside the package, so `pip install` failed on a fresh clone, in CI and in the GitHub Action. Found by
  the clean-checkout test; the package now has its own `backend/README.md`.
- **Repeated `SLM:depend` on the same target with different states:** the last element silently won, so the
  prediction depended on element order. The graph and the diff now use the strongest state
  (session > unspecified > stateless) and the parser warns `DUPLICATE_DEPEND`.
- Missing diagnostics: empty `<SLM:system>` (`NO_COMPONENTS`), undocumented `SLM:stop` attributes
  (`STOP_MODE_UNKNOWN`, `STOP_CHILD_INVALID`, `STOP_TIMEOUT_INVALID`), `polltime` on a wait mode it does not
  apply to (`WAITFOR_POLLTIME_IGNORED`).
- Gate gap: removing a dependency or a readiness wait shrinks the blast radius, so no gate fired. New
  advisory check `ordering-weakened`; the Overview shows an amber "advisory findings" result when an advisory
  check triggers.
- `cg_experiment.sh`: if `slm` detached from the shell (not documented either way), cleanup could leave the
  isolated instance running. Cleanup now also stops the slm whose arguments name `/dev/slm-changeguard`.
- Local API hardening: no Host-header check (DNS rebinding) and no request-body cap before parsing.


Redesign (2026-12-11):
- A hidden tooltip near the right edge widened the page by 18 px on every screen. Hidden tooltips now take no space.
- The left-to-right graph layout made the 5-service demo tiny in the canvas. The graph is now laid out top to bottom.
- On a 390 px screen the Overview result banner squeezed its text into one word per line.

Earlier:

- The Assistant page crashed in current Chrome: `scrollIntoView` returns a Promise and was returned
  from an effect. Effects now use block bodies, and an error boundary isolates page failures.
- Dependency graph: handles were reversed, and edges skipping a layer ran through the intermediate
  nodes. Fixed with staggered layers. The React Flow attribution is no longer hidden.
- CI/CD page and other split layouts overflowed on wide content (`1fr` → `minmax(0,1fr)`).
- Analysis history recorded duplicates on every page load. Identical consecutive reviews are now stored once.
- Unknown `/api/*` paths returned 405 or HTML once the UI was built. They now return a JSON 404 for every method.
- Top-level static files of the build (favicon) were answered with `index.html`.
- The Markdown renderer showed raw backticks inside bold text, and would have italicised text
  between two `snake_case` names.

## UI redesign (2026-12-11)

Implemented: Light / Dark / Hybrid (default) / System themes from semantic CSS variables, persisted and
applied before first paint; Inter and JetBrains Mono (bundled, OFL-1.1); per-module accent colours with
consistent status colours; welcome screen on first use; Overview with a plain-language result, four
metrics, restart-impact comparison chart and derived next steps; PR-style Configuration review with
structured and XML views; Service architecture canvas with fullscreen, inspector and animated
propagation paths; Impact simulator; Runtime validation (evidence + uncertainty explorer, terminal-style
command viewer); Engineering assistant with a supporting dependency-path diagram (new optional
`diagram` field in the assistant response, taken from the prediction; additive API change, tested);
Tests & reports (scenario cards, session run history, gates, copyable CLI/Actions snippets, sandboxed
report preview); collapsible sidebar, ⌘K palette, keyboard shortcuts, contextual help, tooltips,
skeleton loading states. Old URLs redirect.

Not done / limits: run history in Tests & reports is per browser session only (not persisted); the
side-by-side architecture view stacks vertically below 1536 px; chart colours were validated with the
dataviz palette validator, but no full WCAG audit (screen reader, forced colours) was carried out.

## Layout revision (2026-12-11)

First pass: a fixed-height (100dvh) workspace with a display-density setting (Compact default,
Comfortable; persisted) and split panes that scroll internally. On review the Overview was too
congested, so the second pass made it spacious and moved detail behind progressive disclosure:

- Overview: one configuration toolbar (the top-bar selector is hidden there), a result banner with a
  one-sentence summary and a single *Review issue* action, one four-metric summary panel, a larger
  restart-impact chart with an HTML axis caption (no clipped labels; every service label always shown)
  and a three-item review checklist (gates, changes or diagnostics, runtime validation), all derived
  from the API. Quality gates, changes, diagnostics, technical details and analysis history open in
  right-hand drawers (URL `?panel=…`, Esc closes, focus returns). The Overview scrolls naturally.
- Hybrid theme accent changed from teal to indigo; spacing raised (about 20–28 px between sections).
- Configuration review: component list, review and diagnostics; diagnostics get their own column from
  1536 px and follow the review below that. Editor-style XML diff (two equal panes, shared vertical
  scroll, independent horizontal scroll), which fixed long baseline lines overlapping the updated side.
- Service architecture: canvas fills the workspace; the inspector can be hidden (persisted).
- Impact simulator: controls | before/after and graph | details (tabs), details under the controls
  below 1536 px.
- Runtime validation, assistant (fixed input, scrolling conversation) and tests & reports (scenario
  list | detail; gates | CLI/CI; report contents | preview) use split panes.
- Fixed while checking: sr-only labels inside scroll containers stretched the page (scroll containers
  are now positioned); Recharts silently dropped service labels when bars were short (all labels are
  forced); a stray "−" marker on empty diff rows.

## Audit notes (2026-12-11)

Checked against the SDP 8.0 `slm` and `slmctl` pages (re-read for this audit):
- `restart` = stop dependents, stop component, start component, start the dependents that can start. ✅ modelled.
- `-s` = "ignore any stateless dependencies when stopping components". ✅ both modes modelled.
- `-d` (start/restart) = **debug mode** (start with the `SLM:debug` argument list). It has nothing to do with
  dependents; ChangeGuard never uses it.
- `active -v` prints the configured **command**, not the component name. ✅ evidence maps commands to
  components; the demo installs five distinctly named copies of one binary for that reason.
- `stop` is worded "first stops any dependencies" in slmctl; kept open as Q-STOP-WORDING (experiment E8).
- The default `depend` state is not stated (Q-DEFAULT-STATE, experiment E7).
- Not modelled, by design: crash-triggered recovery (`repair`, `-r/-R/-b`), what happens to dependents after
  a crash, real-time timing.

Industry demonstrations (original, synthetic, under `examples/scenarios/09–11`, enforced by the tests):
medical infusion pump (interlock removed: blast radius shrinks, `ordering-weakened`), automotive cockpit
(lane keeping coupled to infotainment: `impact-increase`), industrial robot cell (session cycle rejected by
SLM, plus an e-stop priority downgrade only visible at field level). Each opens in the analysis with one click.

## Remaining tasks

1. Decide on model v3 (`stop -s` stateless dependents *possible*), proposed by the decision rules after E6b/E6d.
   If approved: implement it alongside v1 and v2, write `holdout.xml`, record its predictions, run it on the target
   and accept v3 only if the holdout runs are consistent (docs/EXPERIMENTAL_FINDINGS.md section 9).
2. Commit and push the 24 new bundles and the result updates to `dev` (not done yet).
3. Confirm the CI workflow and composite action run green on GitHub (CI runs on `main` and pull requests;
   the `dev` branch is pushed but CI has not run).
4. Record the demo video (`docs/DEMO.md`).
5. Optional: live-test the LLM rephrasing with `CHANGEGUARD_LLM=anthropic` and a key you provide
   (paid API; only with your approval).
6. Optional: re-check the Devpost rules page in a browser. It returned HTTP 403 to automated fetching,
   so the requirements were taken from your message.

## Runtime evidence (2026-12-11, real QNX 8.0 target)

E1 (`restart cg_logger`, no `-s`, baseline.xml, config sha256 `71e62054e80d…`) was run **3 times** on
2026-12-11 (22:55 UTC) on a QNX Toolkit VirtualBox target (QNX 8.0.0 x86_64, SDP 8.0 Build 141, Windows 11 host).
All three runs: `slmctl … restart cg_logger` exited 0, `cg_logger` got a new PID, and `cg_sensor`, `cg_processor`,
`cg_alert` and `cg_display` **kept their PIDs**. (Sensor, processor and alert depend on the logger directly through
`state="stateless"` edges; display depends statelessly on processor and alert.) ChangeGuard rates every run
*consistent*: 1 confirmed, 4 *resolved: unaffected*. Q-STATELESS-NO-S is therefore observed as *does not propagate*
for this configuration on this target. The services did notice the restart at application level: each logged
`LOGGER_LOST errno=9` and reconnected, which is the behaviour a stateless dependency asks the client to handle.
E2 (`restart -s cg_logger`, same configuration) was run **3 times** on 2026-12-12 (12:10 UTC) on the same
target, and contradicted the static model. All three runs: `slmctl … restart -s cg_logger` exited 0, and **all five**
components got new PIDs. Within about 20 ms of the command, SIGTERM reached `cg_logger`, `cg_alert`, `cg_display` and
`cg_processor`; `cg_sensor` was stopped about 100 ms later, after the new `cg_logger` had started; then sensor,
processor, alert and display started in dependency order (last start about 0.45 s after the command). ChangeGuard
rates every E2 run *DISCREPANCIES* under model v1: 1 confirmed, 4 *unexpected* (predicted unaffected, observed restarted).
Taken together, E1 and E2 show the opposite of the model's reading of `-s` for this configuration on this target:
without `-s` the stateless dependents were left running; with `-s` they were restarted. These verdicts are
against the original model (v1), which is preserved; model v2 (2026-12-12) treats restart -s stateless
dependents as *possible* (see docs/EXPERIMENTS.md, Experimental finding).

E3–E6d ran 3 times each on 2026-12-12 (13:11–13:19 UTC, ChangeGuard revision `d8dcf33`), same target. Results per
condition, with timings and event orders, are in docs/EXPERIMENTAL_FINDINGS.md section 6.2. In short: updated.xml
(E3, E4) and mixed.xml (E5a, E5b) follow the same rule as E1/E2; `stop` and `stop -s` (E6a–E6d) affect exactly the
components `restart` and `restart -s` do; `cg_control` kept its PID in all 12 mixed runs.

Bundles: `evidence/E1-r{1,2,3}-20261211T225501Z.json`, `evidence/E2-r{1,2,3}-20261212T121025Z.json` and 24
`evidence/E3-…` to `evidence/E6d-…` bundles; raw target output in `evidence/raw/`.

## Known limitations

- **Runtime evidence covers four configurations on one target.** 42 runs (E1–E6d, holdout E9a–E9d) on one QNX 8.0
  VirtualBox target with one slm build. This is not a general statement about QNX or SLM, and it says nothing
  about production safety or timing. Model v2 was wrong for `stop -s` on these configurations
  (E6b, E6d); v3 (current) is derived from those runs, so its development results are not validation. E7 and E8 have not been run, so Q-DEFAULT-STATE, Q-STOP-WORDING
  and Q-PREFIX remain unresolved.
  Q-ISOLATED-INSTANCE: `slm -n /dev/slm-changeguard` worked, but the Toolkit image has no system
  `slm`, so coexistence with a running `/dev/slm` was not tested. Q-EXIT-CODES: `slmctl restart`
  returned 0 three times; failure exit codes are still unobserved.
- **Target setup notes.** The Toolkit's VirtualBox image does not contain `slm`/`slmctl`;
  `run_experiments.sh` copies the SDP's binaries into `/data/changeguard/bin` (see docs/QNX_SETUP.md).
- An isolated `slm -n` instance is implied by the documentation but not stated explicitly (Q-ISOLATED-INSTANCE).
- The prediction model covers dependency propagation for `stop` and `restart`. It does not model
  `repair` timing, back-off, application-level reconnect behaviour or real-time scheduling.
- SLM's `<!ENTITY … SYSTEM>` file inclusion is reported as unsupported. Configurations that use it
  must be flattened before analysis.
- One experiment describes one configuration, target image and SDP build. It does not establish
  production safety or real-time behaviour.
- The server is designed for local use (binds to 127.0.0.1, accepts only loopback Host headers, no
  authentication). Set `CHANGEGUARD_ALLOWED_HOSTS` only if you deliberately put it behind a proxy.
- Markdown reports (and therefore PR job summaries) contain component names as written in the XML; table
  cells are escaped, but a hostile name could still add Markdown formatting to its own row.
- The LLM integration is optional, off by default, and has not been exercised against the live API.
