# Project status

Last updated: **2026-12-11**. Submission deadline: 2026-12-15 20:00 CET.

## Summary

The host application is complete and verified on macOS (Apple M1): analysis engine, API, dashboard,
CLI, GitHub Action, reports and assistant. The QNX runtime part (native services, isolated SLM
experiment, evidence import, validation) is implemented and tested against synthetic input, but
it has **not been run on a QNX 8.0 target**. No runtime evidence exists yet, and the UI says
*Runtime validation pending* everywhere evidence would appear.

## Milestones

| # | Milestone | Status |
|---|---|---|
| M0 | Environment, scaffold, CI skeleton | ✅ done |
| M1 | Secure SLM parser and semantic diff | ✅ done, tested |
| M2 | Dependency graph and restart-impact prediction (certain/possible, both `-s` modes) | ✅ done, tested |
| M3 | CLI and GitHub Action with configurable gates | ✅ done, tested locally; action simulated from a non-editable install (not yet run on GitHub) |
| M4 | Native QNX services, isolated SLM experiment, host driver | ⚠️ implemented; **not compiled with qcc, not run on QNX** |
| M5 | Evidence import and prediction validation | ✅ done, tested with synthetic bundles only |
| M6 | FastAPI backend (25 documented operations in OpenAPI) | ✅ done, tested |
| M7 | Dashboard, redesigned: welcome + 7 workspace screens, 4 themes, command palette, guided demo | ✅ done, tested, verified in Chrome (light, dark, hybrid; 390–1920 px) |
| M8 | Deterministic assistant, optional LLM | ✅ deterministic path tested; **LLM path tested only with a fake client** |
| M9 | Reports and documentation | ✅ done |

## Verified results (2026-12-11, actual output, after the audit)

| Check | Result |
|---|---|
| Backend `pytest -q` (Python 3.11.8, project venv) | **127 passed**, 1 third-party deprecation warning (Starlette test client) |
| Clean checkout (only the files Git would commit, copied to an empty folder) + `sh scripts/setup.sh` with Python 3.13.7 and Node 22 | install, **127 backend tests passed**, 21 frontend tests passed (the 2 newest tests were added after the copy), production build, CLI smoke check: **exit 0** |
| Frontend `npm test` (Vitest, jsdom) | **26 passed** (3 files): pages render only API data, welcome, Overview headline/summary/checklist from a real analysis fixture with a single configuration selector, Overview drawers (gates, changes, history), review checklist (≤ 3 items), advisory status, industry examples, pending states, offline error, redirects, themes, density, command palette |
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
- `stop` is worded "first stops any dependencies" in slmctl; kept open as Q-STOP-WORDING (experiment E7).
- The default `depend` state is not stated (Q-DEFAULT-STATE, experiment E5).
- Not modelled, by design: crash-triggered recovery (`repair`, `-r/-R/-b`), what happens to dependents after
  a crash, real-time timing.

Industry demonstrations (original, synthetic, under `examples/scenarios/09–11`, enforced by the tests):
medical infusion pump (interlock removed: blast radius shrinks, `ordering-weakened`), automotive cockpit
(lane keeping coupled to infotainment: `impact-increase`), industrial robot cell (session cycle rejected by
SLM, plus an e-stop priority downgrade only visible at field level). Each opens in the analysis with one click.

## Remaining tasks

1. **Run the QNX experiments** (needs an x86_64 Linux or Windows host with SDP 8.0; see `docs/QNX_SETUP.md`):
   - build with `make -C qnx/services`
   - run `qnx/scripts/run_experiments.sh E1 E2` first, then the full plan
   - fix whatever the first real run exposes
   - import the bundles, and record the outcomes and any script changes here
2. Push to a public GitHub repository (needs your approval) and confirm the CI workflow and the
   composite action run green on GitHub.
3. Record the demo video (`docs/DEMO.md`). Use variant B only if real evidence exists.
4. Optional: live-test the LLM rephrasing with `CHANGEGUARD_LLM=anthropic` and a key you provide
   (paid API; only with your approval).
5. Optional: re-check the Devpost rules page in a browser. It returned HTTP 403 to automated fetching,
   so the requirements were taken from your message.

## Known limitations

- **No runtime evidence.** Every runtime-dependent screen, report section and assistant answer
  states that validation is pending. The five documentation questions (Q-STATELESS-NO-S,
  Q-DEFAULT-STATE, Q-STOP-WORDING, Q-ISOLATED-INSTANCE, Q-EXIT-CODES) remain unresolved, as does
  the `SLM:` prefix question (Q-PREFIX).
- **QNX code is untested on QNX.** `cg_node.c` and `cg_experiment.sh` follow the SDP 8.0
  documentation but have not been compiled or executed there. Readiness via
  `waitfor wait="pathname"` on `/dev/name/local/<name>`, `pidin arg` output, and `use -i` are
  assumptions until the first run.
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
