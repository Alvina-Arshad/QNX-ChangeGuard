# QNX ChangeGuard: Predict, Validate & Explain

[![CI](https://github.com/Alvina-Arshad/QNX-ChangeGuard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Alvina-Arshad/QNX-ChangeGuard/actions/workflows/ci.yml)
[![Licence: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-blue.svg)](LICENSE)
[![Codelab](https://img.shields.io/badge/codelab-GitHub%20Pages-0d9488.svg)](https://alvina-arshad.github.io/QNX-ChangeGuard/)
![QNX SDP 8.0](https://img.shields.io/badge/QNX%20SDP-8.0-1f2937.svg)

**Know the restart impact of a QNX SLM configuration change before you deploy, and check the prediction on a
real QNX 8.0 target.**

ChangeGuard is a host-side developer tool for **QNX SDP 8.0** that reviews changes to **SLM (System Launch and
Monitor)** configurations. It parses the XML securely, explains what changed, predicts which components a
`slmctl restart|stop [-s]` would take down (with the dependency path for each), validates those predictions
against evidence captured on a real QNX 8.0 target, and keeps every version of its model reproducible when the
evidence proves it wrong. It runs as a web dashboard, a CLI and a GitHub Action.

QNX Global Hackathon 2026 · *Developer Tooling & Host Tools* · Apache-2.0 ·
[Live demo](https://qnx-changeguard.onrender.com) · [Codelab](https://alvina-arshad.github.io/QNX-ChangeGuard/) · [Research report](docs/EXPERIMENTAL_FINDINGS.md)

<p align="center"><img src="docs/images/03-service-architecture.png" alt="Service architecture: the demo subsystem's dependency graph with a simulated restart of cg_logger" width="900"></p>

## Results on real QNX 8.0

**42 runs, 14 conditions, 4 configurations**, 3 runs per condition, on a QNX 8.0 virtual target
(`QNX 8.0.0 x86_64`, slm `QNXOS_800-135`). Predictions were recorded before every run except E1 and E2.

| Step | What happened |
|---|---|
| **E1, E2** (baseline) | Plain `restart cg_logger` left its stateless dependents running, as predicted. `restart -s` restarted all four, which the original model **v1** said would keep running → **v2** makes them *possible* for `restart -s` |
| **E3–E6d** (24 runs, three configurations) | v2 held for every restart condition and plain `stop`, and was **contradicted by `stop -s`** (E6b, E6d) → **v3** (current) makes `stop -s` stateless dependents *possible* too |
| **Holdout E9a–E9d** (12 runs, an unseen robot-cell configuration, v3 frozen before the runs) | <!-- HOLDOUT-STATUS -->v3 made **no wrong firm prediction**; v2 would have been wrong 6 times and v1 12 times<!-- /HOLDOUT-STATUS --> |

Firm predictions (goes down / keeps running), counted per component per run. Conditional *possible* predictions
are never counted as correct:

| Model | Development (30 runs): correct · wrong · conditional | Holdout (12 runs): correct · wrong · conditional |
|---|---|---|
| v1 (original) | 78 · 48 · 48 | 72 · 12 · 12 |
| v2 | 78 · 21 · 75 | 72 · 6 · 18 |
| **v3 (current)** | 78 · 0 · 96 *(derived from these runs)* | **72 · 0 · 24** |

These are discrepancies with ChangeGuard's reading of the documentation on one target and one `slm` build, not
reported QNX defects, and they say nothing about production safety or real-time behaviour. ChangeGuard never
simulates runtime results: every number above comes from the bundles in [`evidence/`](evidence).

## How it works

```mermaid
flowchart LR
  subgraph Host["Host: any OS, no QNX needed"]
    XML["SLM XML<br/>baseline + updated"] --> P["Secure parser<br/>(expat + defusedxml)"]
    P --> D["Diff + dependency graph<br/>(NetworkX)"]
    D --> I["Impact model v1/v2/v3<br/>certain vs possible"]
    I --> V["Validation<br/>predicted vs observed"]
    V --> UI["Dashboard<br/>(React, 127.0.0.1)"]
    I --> CLI["CLI / GitHub Action"]
    V --> A["Rule-based assistant<br/>+ reports"]
  end
  subgraph Target["QNX 8.0 target"]
    S["cg_node.c (qcc) as 20 services<br/>QNX message passing"] --- SLM["isolated slm -n<br/>/dev/slm-changeguard"]
    X["cg_experiment.sh<br/>allowlisted slmctl ops"] --> SLM
  end
  X -- "raw output → evidence bundle" --> V
```

| Runs on the host only (no QNX) | Needs a QNX 8.0 target |
|---|---|
| Parsing, review, dependency graph, impact prediction, what-if simulation, assistant, reports, CLI, GitHub Action, **inspecting all 42 recorded runs** | Producing *new* evidence: building the C services with `qcc` and running `qnx/scripts/run_experiments.sh` |

The host never connects to a target. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## For judges: two paths

| | You need | You get |
|---|---|---|
| **A. Host tool** (5 minutes) | Python ≥ 3.11, Node ≥ 22.12. **No QNX, no account, no paid service** | The full dashboard, CLI and Action, with all real QNX evidence already in `evidence/` |
| **B. Reproduce the experiments** | An x86_64 Linux/Windows host with QNX SDP 8.0 (free non-commercial licence) and a QNX 8.0 VM | New runtime bundles from your own target, imported into the same views |

No install at all: a read-only public demo runs at **<https://qnx-changeguard.onrender.com>** (free plan: the first load after a pause takes
about a minute). It is built from this repository's `Dockerfile` ([docs/PUBLIC_DEMO.md](docs/PUBLIC_DEMO.md)) and
shows the same 42 real runs; evidence import is disabled there, and uploads are visible to other visitors.

Path A is below. Path B: [docs/QNX_SETUP.md](docs/QNX_SETUP.md) and the [codelab](docs/CODELAB.md).
After starting the server, open **Runtime validation → Experiment matrix** to inspect the captured evidence;
`changeguard evidence validate evidence/<id>.json` checks any bundle from the command line.

## Quick start

Requirements: Python ≥ 3.11 and Node.js ≥ 22.12 (see `.nvmrc`). No QNX installation is needed for the host tool.

**One command** (macOS, Linux, or Git Bash on Windows). Everything is installed inside the project folder:

```sh
git clone https://github.com/Alvina-Arshad/QNX-ChangeGuard.git && cd QNX-ChangeGuard
sh scripts/verify_env.sh         # read-only check of the prerequisites
sh scripts/setup.sh              # venv, backend, dashboard build, both test suites, CLI smoke check
.venv/bin/changeguard serve      # http://127.0.0.1:8000  (API + dashboard, local only)
```

The same steps by hand:

```sh
python3 -m venv .venv && source .venv/bin/activate      # Windows: py -3.11 -m venv .venv; .venv\Scripts\activate
pip install -e "backend[server,dev]"
cd frontend && npm ci && npm run build && cd ..
changeguard serve
```

Open the dashboard: the welcome screen offers **Start guided demo** (loads the demonstration pair
and walks through the seven workspace screens) or **Analyse my configurations**. The API documentation (OpenAPI) is at `http://127.0.0.1:8000/api/docs`.

Development mode with hot reload:

```sh
changeguard serve                                   # terminal 1: API on 127.0.0.1:8000
cd frontend && npm run dev                          # terminal 2: UI on http://127.0.0.1:5173
```

### Tests

```sh
cd backend && pytest -q            # analysis engine, evidence, validation, API, assistant
cd frontend && npm test            # renderer, API client, page states with a mocked API
cd frontend && npm run build       # type-check and production build
```

Latest verified results: [submission/FINAL_TEST_RESULTS.md](submission/FINAL_TEST_RESULTS.md).

## Why

SLM restarts follow the dependency graph. A one-word edit (`state="stateless"` → `"session"`) can make
restarting a logger also stop the alarm path, which matters in a medical, automotive or industrial system. The
SDP 8.0 documentation describes most of this behaviour but leaves some cases open: what `-s` changes for
stateless dependents, and the default `depend` state. ChangeGuard:

- **does not guess:** it predicts a *certain* and a *possible* set and names the open question behind each
  possible outcome;
- **ships an experiment** that answers each question on a real target, with an isolated SLM instance and native
  QNX services;
- **compares** what was observed with what was predicted, component by component;
- **learns from evidence, visibly:** a contradicted prediction is kept, the model is refined only as far as the
  evidence supports, every version stays inspectable, and the refinement is tested on a holdout;
- **enforces** the reviewed result in CI.

## Features

| Screen | What it does |
|---|---|
| **Welcome** | First-use onboarding: what ChangeGuard does, *Start guided demo* and *Analyse my configurations*. Revisit it from the command palette |
| **Overview** | One configuration toolbar, a plain-language result ("Restart impact has increased" and one sentence why) with a *Review issue* action, a four-metric summary, the restart-impact chart (baseline vs updated; *will go down* vs *may go down*) and a three-item review checklist. Quality gates, changes, diagnostics, technical details and analysis history open in right-hand drawers |
| **Configuration review** | Pull-request-style review: searchable component list, each change with significance and *why it matters*, links to the supporting dependency path, a structured field-by-field view or the raw side-by-side XML, and new / fixed / persisting diagnostics |
| **Service architecture** | Large React Flow canvas (dotted grid, automatic layout, zoom, pan, fullscreen, minimap for larger graphs). Session, stateless and unspecified edges; component inspector; *Simulate restart/stop* with animated propagation paths; baseline, updated or side by side |
| **Impact simulator** | Restart target, documented `slmctl` operation and `-s`, hypothetical dependency edits on an in-memory copy, before/after counts, newly affected / no longer affected lists, and the assumptions and open questions behind conditional predictions |
| **Runtime validation** | *Predicted vs observed*: evidence import, per-component verdicts with PIDs, event timeline, provenance and fingerprints, terminal-style command records. *Uncertainty explorer*: documented behaviour, conditional predictions, unresolved questions, observed behaviour, unsupported/inconclusive results. *Experiment matrix*: every planned condition (E1–E9d), the v1 → v2 → v3 model evolution with exact and conditional counts for development and holdout runs, with the predictions recorded before it ran, what QNX did per component across runs (repeatability), pairwise comparisons (baseline vs updated, restart vs `-s`, stop vs restart), observed propagation over the dependency graph and an event timeline; conditions without evidence show only their recorded prediction. *Experimental findings*: where real evidence contradicted the original model: original prediction, observations, revised prediction, model versions, raw evidence and limitations. Each run can be validated against the current or the original model. Says *Runtime validation pending* until real evidence is imported |
| **Engineering assistant** | Rule-based, cited answers with a supporting dependency-path diagram: why a component is affected, why a change matters, what caused a violation, what to investigate, where the documentation is uncertain. Optional LLM rephrasing requires operator opt-in and per-request consent, and is labelled as generative AI |
| **Tests & reports** | 3 industry examples, 8 engine scenarios and 3 validation self-tests as runnable cards with expected vs actual results; quality gates evaluated live; CLI and GitHub Actions snippets with copy buttons; report preview and HTML/Markdown download |

### Industry examples

Three original, **synthetic** SLM configuration pairs, each showing a different kind of regression. Open
one from the configuration-pair dialog (*Industry examples*) or from *Tests & reports* → *Open in analysis*:

| Example | Regression | What ChangeGuard reports |
|---|---|---|
| Medical: infusion pump | A "faster boot" change removes the pump controller's session dependency on the dose-limit service and that service's readiness wait | The blast radius *shrinks*, so `impact-increase` stays quiet. The advisory `ordering-weakened` and `dependency-change` checks explain that the pump may now start before the drug library is loaded |
| Automotive: cockpit domain | Lane keeping gains a session dependency on the infotainment HMI | Restarting `media_player` now certainly stops `lane_keep`: `impact-increase` fails the review (mixed-criticality coupling) |
| Robotics: robot cell | The safety monitor gains a session dependency on the motion planner, and the e-stop monitor's priority drops from `70f` to `20r` | `CIRCULAR_DEPENDENCY` (SLM rejects cycles, so the cell would not come up), plus a high-significance priority change found at field level |

They are not taken from real products. Their expected results are enforced by the test suite.

The interface has Light, Dark, Hybrid (default) and System themes, Compact (default) and Comfortable
display density, a collapsible sidebar, a command palette (⌘K / Ctrl+K), keyboard shortcuts (`?` lists
them) and contextual help on every screen. Working screens (review, architecture, simulator, validation,
assistant, tests) use split panes that scroll internally on desktop; the Overview scrolls naturally and
keeps detail in drawers.

## Screenshots

| | |
|---|---|
| ![Overview](docs/images/01-overview.png) **Overview**: result, summary and restart-impact chart | ![Configuration review](docs/images/02-configuration-review.png) **Configuration review**: changes, significance, side-by-side XML |
| ![Impact simulator](docs/images/04-impact-simulator.png) **Impact simulator**: certain vs possible, assumptions | ![Experiment matrix](docs/images/05-experiment-matrix.png) **Experiment matrix**: recorded predictions vs real QNX runs |
| ![Model evolution](docs/images/06-model-evolution.png) **Model evolution**: v1 → v2 → v3, development vs holdout | ![Engineering assistant](docs/images/09-engineering-assistant.png) **Engineering assistant**: rule-based, cited answers |

## CLI

```sh
changeguard check  qnx/configs/baseline.xml
changeguard review qnx/configs/baseline.xml qnx/configs/updated.xml          # exit 1: impact increased
changeguard review qnx/configs/baseline.xml qnx/configs/updated.xml --fail-on invalid --format markdown
changeguard impact qnx/configs/baseline.xml cg_logger            # slmctl "restart cg_logger"
changeguard impact qnx/configs/baseline.xml cg_logger -s         # slmctl "restart -s cg_logger"
changeguard evidence import-raw evidence/raw/<id> -o evidence/<id>.json
changeguard evidence validate evidence/<id>.json
```

Exit codes: `0` passed, `1` an enforced check failed or the config is invalid, `2` usage or I/O error.

| Check (`--fail-on`) | Triggers when |
|---|---|
| `invalid` *(default)* | the updated config has errors or could not be parsed |
| `impact-increase` *(default)* | any component's restart blast radius (certain, or certain + possible) grew |
| `new-errors` | the update introduces errors that are not in the baseline |
| `dependency-change` | any dependency was added, removed or changed state |
| `unsupported` | constructs ChangeGuard does not model are present |
| `ordering-weakened` | a dependency or a readiness condition (`SLM:waitfor`) was removed or relaxed: the blast radius shrinks, but a component may now start before what it relied on is ready |

Checks that are not enforced are still reported, as advisory.

### GitHub Action

```yaml
- uses: Alvina-Arshad/QNX-ChangeGuard@main
  with:
    baseline: baseline.xml
    updated: target/slm/system.xml
    fail-on: invalid,new-errors,impact-increase
    ignore-stateless: "false"
```

The Markdown review is written to the job summary. A complete pull-request workflow is in
[examples/github-action/slm-review.yml](examples/github-action/slm-review.yml).

## QNX runtime validation

Running the experiment requires an x86_64 Linux or Windows host with QNX SDP 8.0 and a QNX 8.0
target (QEMU, VMware or VirtualBox) reachable over SSH.

```sh
source ~/qnx800/qnxsdp-env.sh            # Windows: run qnxsdp-env.bat in cmd, then Git Bash
export CG_TARGET=root@<target-ip>        # e.g. the VirtualBox host-only address of the QNX VM
qnx/scripts/run_experiments.sh E9        # builds with qcc, deploys over SSH, runs plan ids from qnx/experiments/plan.tsv
changeguard evidence import-raw evidence/raw/<run-id> -o evidence/<run-id>.json   # on the analysis host
```

Then import the bundles in **Runtime validation** (or `POST /api/evidence`). The 42 recorded runs were produced
exactly this way, from a Windows x86_64 host with the QNX Toolkit VirtualBox target. Details:
- [docs/QNX_SETUP.md](docs/QNX_SETUP.md): host and target setup
- [docs/EXPERIMENTS.md](docs/EXPERIMENTS.md): experiment design
- [docs/CODELAB.md](docs/CODELAB.md): step-by-step tutorial

## Safety and integrity

- **Secure XML:** parsing uses expat with namespaces off, because SLM uses an undeclared `SLM:` prefix.
  defusedxml's protections apply: no entity declarations, no external entities or DTDs, plus size
  and depth limits. SLM's `<!ENTITY … SYSTEM>` include mechanism is reported as unsupported and
  never expanded.
- **Nothing from an uploaded configuration is executed.** The host only analyses.
- **The server binds to 127.0.0.1**, accepts only loopback `Host` headers (so a web page cannot use DNS
  rebinding to read it), caps request bodies at 16 MiB, and has no endpoint that reaches a target. The only commands
  that ever run on a target come from `qnx/scripts/`, which a developer runs by hand. The experiment
  script:
  - allowlists the operations (`restart` or `stop`, on `cg_*` components only)
  - uses its own `slm -n /dev/slm-changeguard` instance
  - refuses to start if that control path already exists
- **Provenance is explicit:** every result is `static`, `runtime`, `synthetic`, `hypothetical` or
  `documented`. The API rejects synthetic bundles as runtime evidence.
- **One experiment is not a safety case.** Observations apply to the tested configuration, target
  and build only. They do not establish production safety or real-time behaviour.
- **The LLM is optional:** it is off unless the operator sets `CHANGEGUARD_LLM=anthropic` and the
  `anthropic` package is installed, and each request needs explicit consent. Without consent,
  nothing leaves the machine.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): components, data flow and the prediction model
- [docs/EXPERIMENTS.md](docs/EXPERIMENTS.md): the runtime experiment plan and evidence format
- [docs/EXPERIMENTAL_FINDINGS.md](docs/EXPERIMENTAL_FINDINGS.md): research questions, hypotheses, recorded predictions, results (development and holdout) and threats to validity
- [Codelab](https://alvina-arshad.github.io/QNX-ChangeGuard/) ([source](docs/CODELAB.md)): tutorial, from SLM semantics to a holdout-validated model on QNX 8.0
- [docs/DEMO.md](docs/DEMO.md): demonstration script (under 3 minutes)
- [docs/PUBLIC_DEMO.md](docs/PUBLIC_DEMO.md): the opt-in, read-only hosted demo mode (Docker, Render free plan)
- [docs/QNX_SETUP.md](docs/QNX_SETUP.md): obtaining SDP 8.0 and a QNX 8.0 virtual target
- [PROJECT_STATUS.md](PROJECT_STATUS.md): what is done, what is verified, known limitations
- [evidence/README.md](evidence/README.md): the 42 recorded runs
- [submission/](submission): Devpost text, build instructions, test results, video script

## Repository layout

```
backend/changeguard/   slm/ (secure parser, model, diff), graph, impact, analysis, evidence,
                       validation, uncertainty, explain, llm, report, store, testlab, api/, cli
backend/tests/         pytest suite
frontend/              React + TypeScript + Tailwind + React Flow + Recharts dashboard
qnx/services/          native demo services (C, QNX message passing), qcc Makefile
qnx/configs/           demo SLM configurations (synthetic medical-equipment subsystem)
qnx/scripts/           on-target experiment, cleanup, host driver
qnx/experiments/       experiment plan
examples/scenarios/    Test scenarios (synthetic)
evidence/              captured runtime bundles (real only, raw target output in raw/)
docs/                  setup, architecture, experiments, codelab, demo
```

All example configurations and services are original. No QNX SDK files are included.

## Known limitations

- Runtime evidence comes from one QNX 8.0 VirtualBox target, one `slm` build and four configurations (42 runs).
  It is not a statement about QNX in general, other builds or hardware.
- ChangeGuard models dependency propagation, not timing, resource use or real-time behaviour. One experiment is
  not a safety case.
- v3 passed the holdout partly by leaving some outcomes *possible*; the stricter observed rule (R1) is reported,
  not adopted as the model.
- E7 (default `depend` state) and E8 (`stop` wording) were planned but not run, so those questions stay open.
- The optional LLM rephrasing in the assistant has only been tested with a fake client. It is off by default.
- Experiments are started by hand from the command line; the server has no endpoint that reaches a target.

## Licence

Apache License 2.0, see [LICENSE](LICENSE). Third-party dependency licences are listed in
[THIRD_PARTY.md](THIRD_PARTY.md). QNX SDP, `slm` and `slmctl` are QNX products and are not included.
