# Architecture

ChangeGuard has three independent parts that share one data contract:

```
            ┌───────────────────────── host (any OS) ──────────────────────────┐
 SLM XML ──►│ secure parser ─► model ─► diff ─► graph ─► impact ─► analysis    │──► CLI / GitHub Action
            │                                              │            │      │
            │                         evidence bundles ─► validation ◄──┘      │──► FastAPI (127.0.0.1)
            │                                              │                   │        │
            │            uncertainty registry ◄────────────┤                   │        ▼
            │            deterministic assistant ◄─────────┤  (optional LLM)   │   React dashboard
            │            report (HTML / Markdown) ◄────────┘                   │
            └──────────────────────────────────────────────────────────────────┘
                                           ▲ evidence/*.json (copied by hand / script)
            ┌──────────── QNX 8.0 target (QEMU / VMware / VirtualBox) ─────────┐
            │ slm -n /dev/slm-changeguard  ◄─ cg_experiment.sh (allowlisted)   │
            │ cg_node.c built as 20 cg_* services (medical/mixed/robot; QNX IPC)│
            └──────────────────────────────────────────────────────────────────┘
```

The host never connects to a target. Runtime data reaches the host only as evidence bundles that a
developer produced with `qnx/scripts/run_experiments.sh`.

## Provenance classes

Every object the API returns carries one of the classes below, and the UI shows it as a badge.

| Class | Meaning | Produced by |
|---|---|---|
| `static` | Prediction from the configuration and the documented semantics | `impact.py`, `analysis.py` |
| `runtime` | Observed on a real QNX target | `evidence.py` (`import_raw` on target output) |
| `synthetic` | Generated for testing ChangeGuard itself | `synthetic.py`, used only by tests and the test scenarios |
| `hypothetical` | Prediction on an edited in-memory copy | `POST /api/whatif` |
| `documented` | A statement taken from the SDP 8.0 documentation, with a URL | `references.py` |

The evidence import endpoint rejects bundles whose provenance is not `runtime`. A bundle generated
by `synthetic.py` carries `META synthetic 1` and is classified as synthetic on import.

## Backend modules (`backend/changeguard/`)

| Module | Responsibility |
|---|---|
| `slm/safe_xml.py` | expat parser with namespaces off. SLM uses an undeclared `SLM:` prefix, which namespace-aware parsers reject. It rejects entity declarations, external entities and DTD references using defusedxml's exceptions, and enforces size (2 MiB) and depth (32) limits |
| `slm/parser.py`, `slm/model.py` | Builds the typed model: components, modules, dependencies, priority, repair, waitfor, stop and the other documented elements. Emits about 30 diagnostic codes with line numbers, e.g. `COMMAND_MISSING`, `MISSING_DEPENDENCY`, `CIRCULAR_DEPENDENCY`, `DEPEND_STATE_UNSPECIFIED`, `DUPLICATE_DEPEND`, `UNSUPPORTED_ELEMENT`. A repeated `depend` on the same target uses its strongest state (session > unspecified > stateless) in the graph and the diff |
| `slm/diff.py` | Semantic diff: component, field, dependency and module changes, each with a significance level and an explanation, plus new, resolved and persisting diagnostics |
| `graph.py` | NetworkX graph (edge = dependent → prerequisite, labelled with the state), cycles, start layers, the UI graph payload |
| `impact.py` | Restart/stop prediction (see below), baseline vs updated comparison, blast-radius matrix |
| `analysis.py` | Pair analysis and the configurable quality gates used by the CLI, Action, API and report: `invalid`, `new-errors`, `impact-increase`, `dependency-change`, `unsupported`, `ordering-weakened` (a removed dependency or relaxed `waitfor`: smaller blast radius, weaker startup ordering) |
| `evidence.py` | Evidence bundle schema `changeguard.evidence/v1`: raw-output import, SHA-256 fingerprints, verification of the config hash |
| `validation.py` | Predicted vs observed comparison (see below); `validate(bundle, model)` validates against any model version |
| `findings.py` | Experimental findings: groups runtime runs where the original model (v1) produced discrepancies and compares them with every later model version (development vs holdout), computed from the stored bundles |
| `experiments.py` | Experiment programme: loads `qnx/experiments/plan.tsv`, records every model version's predictions per condition in `predictions.json` (append-only, `recorded_after_runs` when runs already existed), and builds the comparison matrix, pairwise comparisons, repeatability, recovery times and timelines from runtime bundles (`GET /api/experiments`) |
| `uncertainty.py` | Registry of the open documentation questions, and the status of each question given the imported runtime evidence |
| `explain.py` | Deterministic assistant: intent classification, handlers, citations. Configuration citations carry the verbatim line from the stored XML (`excerpt`) |
| `llm.py` | Optional rephrasing through the Anthropic API. Requires operator opt-in, the SDK and per-request consent. It only replaces the prose: citations, diagram and the deterministic text are kept as computed, and verbatim excerpts are not sent |
| `report.py` | HTML and Markdown engineering review reports |
| `store.py` | SQLite store: configurations, analysis history, evidence |
| `testlab.py` | Scenario runner with a path-traversal guard. `POST /api/testlab/{id}/load` stores a scenario's pair (origin `example`) so the industry examples open like uploads |
| `api/app.py` | FastAPI factory (`create_app`) with OpenAPI at `/api/docs`. Errors use the format `{"error": {"code", "message"}}`. Middleware: loopback-only `Host` header (DNS-rebinding guard, `CHANGEGUARD_ALLOWED_HOSTS` to extend) and a 16 MiB request-body cap |
| `cli.py` | `check`, `review`, `impact`, `evidence import-raw`, `evidence validate`, `experiments preregister`, `experiments matrix`, `serve`; `impact` and `evidence validate` take `--model 1\|2\|3` |

## Prediction model

The SDP 8.0 documentation for `slm` and `slmctl` gives these rules:

- a `session` dependent is stopped before its prerequisite stops or restarts
- a `stateless` dependent is unaffected
- `restart` stops dependents, stops the component, starts it, then starts the dependents
- `slmctl restart -s` "ignores any stateless dependencies when stopping"

Two points are not settled by the text:

- **Q-STATELESS-NO-S:** `-s` exists, which suggests that *without* it stateless dependents are
  considered. That contradicts the rule that stateless dependents are unaffected.
- **Q-DEFAULT-STATE:** the default when `<SLM:depend>` has no `state` attribute is not given.

`impact.predict()` therefore walks the reverse dependency graph from the target and returns two sets:

- **certain:** reachable through edges that propagate under every reading, i.e. `session` edges.
- **possible:** reachable only if a `stateless` edge (without `-s`; with `restart -s` from model v2; with `stop -s` from model v3) or an unspecified edge propagates.
  Each possible component lists the exact condition and the question id behind it.

Every affected component has a shortest dependency path, which the UI draws on the graph.
`compare()` classifies each component as one of: newly affected, escalated (possible → certain),
still affected, de-escalated, no longer affected, unaffected, added, or removed.

The simulator never assumes that editing XML restarts anything: slm reads its configuration at startup.

### Model versions

`impact.MODEL_VERSIONS` records every reading of the documentation the model has used. `predict()`,
`compare()` and `validate()` take a `model` argument; `CURRENT_MODEL` is the default and
`ORIGINAL_MODEL` stays callable, so earlier results remain reproducible.

| Version | Stateless dependents with `-s` | Basis |
|---|---|---|
| v1 (2026-12-11) | `restart -s` and `stop -s`: unaffected (certain) | Initial reading of the `slmctl -s` wording |
| v2 (2026-12-12) | `restart -s`: **possible**, question Q-STATELESS-WITH-S. `stop -s`: unaffected as in v1, flagged Q-STATELESS-STOP-S | Experiment E2 (3 runs, real QNX 8.0 target) contradicted v1 for `restart -s` |
| v3 (2026-12-12, **current**) | `restart -s` and `stop -s`: **possible** (Q-STATELESS-WITH-S, Q-STATELESS-STOP-S) | E6b and E6d contradicted v2 for `stop -s`. Predictions for holdout E9a–E9d were frozen first; 12 holdout runs, 0 wrong firm predictions |

Each version changes only the case its evidence covers. Plain `restart`/`stop`, session edges and unspecified edges
are identical in all versions (regression-tested in `tests/test_model_versions.py`). Evidence bundles are
never modified: the same bundle is validated against any version (`GET /api/evidence/{fp}?model=1`).
`GET /api/experiments` also reports, per model and for development and holdout runs separately, how many firm
predictions were correct or wrong and how many were left conditional (never counted as correct).
`GET /api/findings` returns the runs where v1 produced discrepancies, with every version's verdicts, the version that
first explained them and whether they were development or holdout runs, the
control experiment, documentation facts, raw `slmctl` output and limitations; `GET /api/models` lists the versions.
`GET /api/experiments` returns every plan condition with its recorded predictions and, where runtime bundles
exist, per-component observations classified as confirmed, conditional observed, unexpected or inconclusive
(a condition without bundles is `not_run`; nothing is filled in).

## Validation model

`validation.observe()` uses two independent sources for each component:

1. **slm's view:** PIDs and states from `slmctl -n /dev/slm-changeguard "active -v"`, sampled until
   stable before and after the operation.
2. **The service's view:** `START` and `STOP signal=N` lines that the service wrote itself during the operation window.

If both sources agree, the observation is firm. If they disagree, or neither is available, the
component is `inconclusive`. A component that is gone after the operation is `absent`.

| Verdict | Meaning |
|---|---|
| `confirmed` | prediction matched the observation |
| `unexpected` | predicted unaffected, but it restarted or stopped |
| `missed` | predicted certainly affected, but it kept running |
| `resolved_affected` / `resolved_unaffected` | a *possible* prediction, decided by this experiment |
| `inconclusive` | sources disagree, or the subsystem never became stable |
| `missing_observation` | no data for the component |

A run's status is `discrepancies` if any component is unexpected or missed. Otherwise it is
`inconclusive` if the subsystem was unstable or any component is inconclusive or missing.
Otherwise it is `consistent`. A question is marked *observed* only from runtime bundles, and
only from components whose possible outcome depended on that single question. Every result
carries the caveat that it covers one configuration, target and build.

## Frontend (`frontend/src/`)

React 19, TypeScript, Tailwind CSS 4, React Flow (`@xyflow/react`) and Recharts.

- `api/`: typed client and response types; every screen renders only API data.
- `state/workspace.tsx`: the selected baseline/updated pair, `-s` mode and enforced gates
  (persisted in localStorage); runs the pair analysis once for all screens.
- `theme/theme.tsx` and `index.css`: Light, Dark, Hybrid and System themes as semantic CSS variables
  (`--cg-*`) and Compact/Comfortable density (`--d-*` spacing variables on `html[data-density]`), both
  persisted in localStorage and applied before first paint. `.ws`/`.ws-fill`/`.pane` classes give
  desktop pages a viewport-height workspace whose panes scroll internally. SVG colours (charts, graph
  edges) read the same variables. Each module has its own accent (`data-module`).
- `lib/insights.ts`: plain-language reading of an analysis (headline, worst increase, next steps),
  derived only from the API result.
- `components/`: shell (collapsible sidebar, top bar, configuration-pair dialog, ⌘K command palette,
  keyboard shortcuts, guided demo), design-system primitives, graph, chart, XML viewer, safe
  Markdown renderer, error boundary.
- `pages/`: Welcome plus seven workspace screens (Overview, Configuration review, Service
  architecture, Impact simulator, Runtime validation, Engineering assistant, Tests & reports),
  lazy-loaded per route. The pre-redesign URLs redirect to the new ones.

Each screen handles loading, error and empty states explicitly. For example, Runtime validation
shows an error, not "pending", when the API is unreachable.

## QNX side (`qnx/`)

- `services/cg_node.c`: one native implementation, built as five executables. It uses QNX message
  passing: `name_attach` registers `/dev/name/local/<name>`, then `name_open`, `MsgSend`,
  `MsgReceive`, `MsgReply`, and `ConnectDetach` on `_PULSE_CODE_DISCONNECT`. Each service appends
  timestamped lifecycle lines (`START`, `READY`, `STOP signal=N`, `SERVER_LOST`, …) to its own file.
- `configs/`: demo baseline and updated configurations, plus a probe configuration for the
  default-state question. Readiness uses `waitfor wait="pathname"` on the service's name.
- `scripts/cg_experiment.sh`: POSIX sh, runs on the target as root. See [EXPERIMENTS.md](EXPERIMENTS.md).
- `scripts/run_experiments.sh`: host driver that builds with `qcc`, deploys over SSH, runs the plan
  and imports the bundles.

## Security boundaries

- Uploaded XML is data. Nothing in it is resolved, fetched or executed.
- The API binds to `127.0.0.1` (`changeguard serve`), answers only loopback `Host` names and rejects
  bodies over 16 MiB. `/api/health` reports `remote_execution: false`; there is no endpoint that contacts a target.
- The experiment script refuses to start if `/dev/slm-changeguard` already exists. It never uses
  `/dev/slm`, accepts only `restart`/`stop` on `cg_*` components and configuration files from its own
  directory, and terminates its own slm instance and any leftover demo processes on exit. If slm turns
  out to detach from the shell, cleanup finds it by its own `-n /dev/slm-changeguard` argument.
