# Devpost submission: copy-paste fields

Category: **Developer Tooling & Host Tools** · Individual entry · Rules: https://qnx.devpost.com/rules
Every number in this file comes from the committed evidence and the recorded test runs
([FINAL_TEST_RESULTS.md](FINAL_TEST_RESULTS.md)).

---

## Project name (44 / 60 characters)

```
QNX ChangeGuard: Predict, Validate & Explain
```

## Elevator pitch (178 / 200 characters)

```
Predict which services a QNX SLM configuration change will take down, then check it on a real QNX 8.0 target. 42 real runs found two wrong assumptions; the fix held on a holdout.
```

## Built with (25 tags)

```
QNX 8.0
QNX SDP 8.0
QNX Neutrino RTOS
QNX SLM
QNX Toolkit
C
Python
TypeScript
React
FastAPI
NetworkX
defusedxml
XML
SQLite
React Flow
Tailwind CSS
Recharts
Vitest
Pytest
GitHub Actions
GitHub Pages
VirtualBox
SSH
GNU Make
REST API
```

## Links

| Field | Value |
|---|---|
| Repository ("Try it out") | https://github.com/Alvina-Arshad/QNX-ChangeGuard |
| Live demo (read-only, free plan: first load can take about a minute) | https://qnx-changeguard.onrender.com |
| Codelab / tutorial URL | https://alvina-arshad.github.io/QNX-ChangeGuard/ |
| Release | https://github.com/Alvina-Arshad/QNX-ChangeGuard/releases (latest) |
| Video | *your YouTube link* |

## Codelab description (for the Best Codelab/Tutorial field)

```
"From Configuration Changes to Restart Impact: A Practical Guide to QNX 8.0 SLM Dependency Analysis" is a 12-part hands-on tutorial. It teaches SLM session and stateless dependencies with real XML, has readers compare configurations and predict restart impact with copyable commands and expected outputs, and shows how to run a controlled slmctl experiment on a QNX 8.0 target. It then walks through two real discoveries where the evidence contradicted the prediction model, how the model was refined, and how the refinement was tested on an unseen holdout configuration. Each part is marked host-only or QNX-target-required; parts 7-9 use the 42 real runs committed to the repository, so no target is needed to follow them. Includes CI/CD integration, knowledge checks, a final challenge with solution, troubleshooting and official QNX references.
```

---

## Project story (paste into "About the project", Markdown)

## Inspiration

On QNX, the System Launch and Monitor (SLM) starts and restarts services along the dependencies declared in
its XML configuration. Changing one attribute, `state="stateless"` to `state="session"`, can mean that
restarting a logging service also stops an alarm path. In a medical device, a car or a robot cell, a reviewer
should see that before the change ships.

When I read the SDP 8.0 `slm` and `slmctl` pages closely, I found that most of the behaviour is documented but
not all of it: what `-s` does to stateless dependents and what the default `depend` state is are left open. Most
configuration tools would quietly pick one interpretation. I wanted a tool that says which parts of its
prediction are documented, which are conditional, and then checks them on a real QNX target.

## What it does

ChangeGuard is a host-side developer tool for QNX SDP 8.0 with a web dashboard, a CLI and a GitHub Action.

- **Configuration review**: parses two SLM configurations securely, explains every change at field level, rates
  its significance and links it to the dependency path it affects. It reports invalid configurations, circular
  dependencies and constructs it does not model.
- **Service architecture**: an interactive dependency graph with session and stateless edges that animates the
  propagation of a simulated `slmctl restart` or `stop`.
- **Impact prediction**: for any component and documented operation (`restart`, `stop`, with or without `-s`), a
  *certain* and a *possible* set of affected components, each with its dependency path and the open documentation
  question behind it. A what-if simulator applies hypothetical edits to a copy.
- **Runtime validation**: imports evidence captured on a real QNX 8.0 target by the repository's scripts and
  compares it with the prediction component by component: confirmed, unexpected, missed, resolved or inconclusive.
- **Experiment matrix and findings**: every planned experiment with its prediction recorded before it ran, what
  QNX did across repeated runs, and every place where the evidence contradicted the model. All model versions
  stay selectable, so every discrepancy can be reproduced.
- **Engineering assistant**: rule-based, cited answers ("why is this component affected?") with a dependency-path
  diagram and links to the QNX documentation, configuration lines and experiments.
- **CI**: `changeguard review` and the GitHub Action fail a pull request on configurable checks such as increased
  restart impact or new configuration errors, and write a Markdown review to the job summary.

## How I built it

- **Host:** Python 3.11, FastAPI and NetworkX. XML parsing uses expat with defusedxml protections; SLM's undeclared
  `SLM:` prefix needs namespaces off. SQLite stores analyses and imported evidence. The dashboard uses React,
  TypeScript, Tailwind CSS, React Flow and Recharts.
- **QNX side:** one native C program (`cg_node.c`) built with `qcc` from QNX SDP 8.0 into 20 named demonstration services, using QNX message passing
  (`name_attach`, `name_open`, `MsgSend`, `MsgReceive`, `MsgReply`). An on-target script runs them under a
  separate `slm -n /dev/slm-changeguard` instance. It executes one allowlisted `slmctl` operation, samples
  `slmctl -v` before and after until the subsystem is stable, and records raw output with timestamps and the
  configuration's SHA-256. A host script builds, deploys over SSH, runs the experiments and collects the results.
- **Quality:** 169 backend tests (pytest), 35 frontend tests (Vitest) and GitHub Actions CI, which also runs the
  Action against the repository's own configurations.

## QNX-specific technology

- **QNX SDP 8.0** toolchain: `qcc -Vgcc_ntox86_64`, GNU Make.
- **QNX 8.0 target:** the QNX Toolkit VirtualBox image (`QNX 8.0.0 x86_64`, kernel build `2026/10/30-09:10:05EDT`),
  reached over SSH on a host-only network.
- **SLM:** `slm` and `slmctl` from the SDP (`slm` package `com.qnx.qnx800.target.base.slm`, tag
  `QNXOS_800-135`), run as an isolated instance with its own control path, so no system service is ever
  touched. The script refuses to start if that path already exists, and it accepts only `restart` or `stop` on
  `cg_*` components.
- **Documented SLM semantics** implemented in the model: session vs stateless `depend`, the four-step
  `slmctl restart` order, `-s`, circular-dependency errors, `SLM:waitfor`, `SLM:repair` and more. Anything the
  documentation does not settle is an explicit open question.

## Experimental method

Each condition is defined in `qnx/experiments/plan.tsv`. Its prediction is recorded in an append-only file
**before** it runs, except for E1 and E2, the first experiments. Each condition runs three times from a freshly
started subsystem. A run captures:

- the QNX version, `slm` build and configuration fingerprint;
- the exact command and its exit status;
- process IDs before and after, service lifecycle events and timings.

Predictions are compared per component per run. *Possible* predictions are reported separately and never
counted as correct.

## Results: 42 real runs, 14 conditions, 4 configurations

All runs come from one QNX 8.0 virtual target, recorded on 11–12 December 2026. Every run exited normally, and
the three repeats of every condition agreed.

1. **E2 contradicted my original model.** `slmctl restart -s cg_logger` restarted all four stateless dependents of
   the logger, which model v1 said would keep running. A plain `restart` (E1) left them running, as predicted.
   **Model v2** made them *possible* for `restart -s`.
2. **E3–E6d (24 runs on three configurations)** confirmed v2 for every restart condition and plain `stop`, and
   **contradicted it for `stop -s`** (E6b, E6d). I had deliberately not carried the restart result over to
   `stop -s` without evidence; the evidence showed it behaves the same on this target. **Model v3** (current)
   makes `stop -s` stateless dependents *possible* too.
3. **Holdout E9a–E9d (12 runs):** a robot-cell configuration that played no part in building v3, with branching,
   mixed dependencies, multiple prerequisites and an independent control. I froze and pushed v3's predictions
   before running anything.

| Model | Development (30 runs): correct · wrong · conditional | Holdout (12 runs): correct · wrong · conditional |
|---|---|---|
| v1 (original) | 78 · 48 · 48 | 72 · 12 · 12 |
| v2 | 78 · 21 · 75 | 72 · 6 · 18 |
| **v3 (current)** | 78 · 0 · 96 (derived from these runs) | **72 · 0 · 24** |

On the holdout, v3 made no wrong firm prediction. v2 would have failed on `stop -s` again, and v1 on both `-s`
conditions. A simple observed rule was right in all 96 holdout component-runs: session edges always propagate,
and stateless edges only with `-s`. v3 passed partly by leaving two components *possible*, and I report that
openly.

These are discrepancies with my reading of the documentation on one target and one `slm` build. I am not
claiming they are QNX defects, that they hold for every configuration or version, or that they say anything
about production safety or real-time behaviour.

## What makes it different

ChangeGuard was wrong twice in public, and the tool shows it. The *Experimental findings* view lists each
contradiction with:

- the original prediction;
- the raw QNX output;
- the revised prediction;
- the limits of the evidence.

Any run can be switched between models v1, v2 and v3 to reproduce what each would have said. The model was
refined only as far as the evidence supported, and then tested on a configuration it had never seen. I don't know
of another SLM configuration tool that separates documented behaviour, conditional predictions, open questions
and experimentally observed behaviour, or that tests its own predictions on a real target and keeps the history.

## Impact

Teams that ship QNX systems with SLM review configuration changes, whether in automotive, medical, industrial
automation or robotics. ChangeGuard turns "an attribute changed" into "these services will now go down together,
here is the path, here is how sure we are", and can block the change in CI. The experiment kit lets a team check
the uncertain cases on its own target and build instead of relying on anyone's reading of the documentation,
including mine.

## Challenges

- **No QNX host on my Mac.** SDP 8.0 supports Linux and Windows x86_64 hosts only. I built the host tool on macOS
  and ran every QNX step on a Windows laptop with the QNX Toolkit VirtualBox target, moving the evidence across by
  hand.
- **An undeclared XML prefix.** SLM files use `SLM:` without a namespace declaration, which namespace-aware
  parsers reject. I parse with namespaces off and keep the defusedxml protections.
- **Not papering over the documentation.** The hardest part was resisting a confident answer where the
  documentation has none, and designing experiments that could actually prove my model wrong.

## Accomplishments

- 42 real QNX 8.0 runs, 12 of them an independent holdout, with predictions recorded before the runs and no run
  discarded.
- Two genuine discrepancies found and corrected, every model version still reproducible, and the correction
  confirmed on unseen data.
- A complete, tested host tool that judges can run without QNX, an account or any paid service.

## What I learned

How SLM actually orders a restart, how much of a platform's behaviour lives in the gaps between documentation
pages, and that recording a prediction before running an experiment is what makes the result worth anything.

## How I used AI

I built ChangeGuard with Claude Code, an AI coding assistant, as a pair programmer. I set the goals, engineering
rules and architecture, made the decisions about the model and the experiments, and ran every QNX step myself:

- installing SDP 8.0 and the VM;
- building with `qcc`;
- running all 42 experiments on my own target.

Much of the code and documentation was written with the assistant, then reviewed and tested by me. Every runtime
result comes from my QNX target; none was generated.

Inside the application, the engineering assistant is **rule-based**: its answers are computed from the analysis,
the dependency graph, the documentation references and the evidence. An optional LLM can rephrase an answer.
It is off by default, needs the operator to enable it and explicit consent on each request before any
configuration content leaves the machine, never changes a calculation, and has only been tested with a fake
client.

## What's next

- Run the two remaining planned experiments: E7 (default `depend` state) and E8 (`stop` wording).
- Repeat the programme on real hardware and other SDP builds.
- Model more of SLM (`SLM:waitfor` timing, `SLM:repair`, modules).
- Publish the CLI on PyPI and the Action on the GitHub Marketplace.

## Known limitations

- Runtime evidence covers one QNX 8.0 virtual target, one `slm` build and four configurations (42 runs).
- E7 and E8 were not run, so the default `depend` state is still an open question, modelled both ways.
- ChangeGuard predicts dependency propagation, not timing, resource use or real-time behaviour.
- The optional LLM rephrasing has only been tested with a fake client.
- Experiments are started from the command line; the server has no endpoint that reaches a target.

---

## Form field: "Build and run instructions: QNX version, target (hardware or QEMU), and toolchain used"

```
QNX version: QNX SDP 8.0 (QNX OS 8.0.0). Target kernel: "QNX vbox-qnx800-x86_64 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64". slm from the SDP: package com.qnx.qnx800.target.base.slm, tag QNXOS_800-135.

Target: an x86_64 QNX 8.0 virtual machine. It is not physical hardware and not QEMU: it is the VirtualBox image created and started with the QNX Toolkit extension for VS Code, reached over SSH on a VirtualBox host-only network.

Toolchain: QNX SDP 8.0 installed with QNX Software Center on a Windows x86_64 host. Builds use qcc -Vgcc_ntox86_64 with GNU Make (qnx/services/Makefile). Git Bash and OpenSSH run the experiment scripts. The host tool itself is Python 3.11 + Node 22 and runs on macOS, Linux or Windows.

1) Host tool. No QNX, account, API key or paid service needed:
   git clone https://github.com/Alvina-Arshad/QNX-ChangeGuard.git && cd QNX-ChangeGuard
   sh scripts/setup.sh            # venv, install, dashboard build, 169 backend + 35 frontend tests, CLI smoke check
   .venv/bin/changeguard serve    # open http://127.0.0.1:8000 and click "Start guided demo"
   The 42 real QNX runs are in evidence/: import them under Runtime validation, or run
   .venv/bin/changeguard evidence validate evidence/E2-r1-20261212T121025Z.json --model 1

2) Reproducing the QNX experiments (needs SDP 8.0 + a QNX 8.0 target):
   Windows: run C:\Users\<you>\qnx800\qnxsdp-env.bat in cmd, then start Git Bash (Linux: source ~/qnx800/qnxsdp-env.sh)
   export CG_TARGET=root@<target-ip>
   qnx/scripts/run_experiments.sh E1 E2      # builds with qcc, deploys over SSH, runs each condition 3x on an isolated slm instance
   changeguard evidence import-raw evidence/raw/<run-id> -o evidence/<run-id>.json

Full instructions: submission/BUILD_AND_RUN_INSTRUCTIONS.md and docs/QNX_SETUP.md
```

## Form field: "Explain how your project meets the main technology requirement"

```
ChangeGuard is a host-based developer tool for QNX 8.0 development. It reviews QNX SLM (System Launch and Monitor) configurations and predicts what slmctl restart/stop will take down. It then checks those predictions against evidence it captures on a real QNX 8.0 target. QNX products used, and where to see each:

- QNX SDP 8.0 + qcc: one native C program, qnx/services/cg_node.c, is built with qcc -Vgcc_ntox86_64 (qnx/services/Makefile) into 20 named demonstration services, plus the qnx/services/cg_ts.c timestamp helper (clock_gettime). Demo 1:20.

- Neutrino message passing: cg_node.c registers each service with name_attach(), connects to its prerequisites with name_open(), and exchanges data with MsgSend()/MsgReceive()/MsgReply(). When a prerequisite restarts, dependents log LOGGER_LOST and reconnect. Those lifecycle logs are part of every evidence bundle (evidence/raw/<run>/events/).

- slm and slmctl (QNX SDP 8.0): the subject of the tool. qnx/scripts/cg_experiment.sh starts an isolated instance, slm -n /dev/slm-changeguard, with our configurations (qnx/configs/*.xml). It runs one allowlisted slmctl operation (restart/stop, optionally -s, cg_* components only) and samples slmctl -v until the subsystem is stable. It records PIDs before/after, exit codes, the target's uname, slm's use -i build info and the config SHA-256. It never touches /dev/slm or system services.

- QNX 8.0 target via the QNX Toolkit VS Code extension: an x86_64 VirtualBox VM, where all 42 runs were executed (evidence/, 14 conditions x 3 runs, 4 configurations). qnx/scripts/run_experiments.sh builds, deploys over SSH and collects the raw output.

- QNX documentation-based analysis on the host: backend/changeguard/slm/parser.py (parse_config) reads SLM:system/component/depend/waitfor/repair/... with the undeclared SLM: prefix, securely, via backend/changeguard/slm/safe_xml.py. backend/changeguard/impact.py (predict, compare) implements the documented session/stateless and slmctl restart semantics, with "certain" vs "possible" where the docs are ambiguous. backend/changeguard/validation.py (validate) compares the predictions with the QNX evidence.

What the QNX evidence showed: restart -s (E2) and stop -s (E6b, E6d) also took down stateless dependents, which contradicted my original reading of the slmctl docs. The model was refined twice (v1 -> v2 -> v3). On a 12-run holdout configuration whose predictions were frozen in advance, v3 made no wrong firm prediction. Demo 1:35-2:20; in the app: Runtime validation -> Experimental findings and Experiment matrix -> Model evolution. Write-up: docs/EXPERIMENTAL_FINDINGS.md. These results come from one target and one slm build; they are not QNX defect reports.
```

## QNX environment used (for any "QNX version" field)

```
QNX SDP 8.0 on a Windows x86_64 host (qcc -Vgcc_ntox86_64, GNU Make, Git Bash)
Target: QNX Toolkit VirtualBox image, uname "QNX vbox-qnx800-x86_64 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64"
slm: com.qnx.qnx800.target.base.slm, TAGID QNXOS_800-135, run as an isolated instance (slm -n /dev/slm-changeguard)
```
