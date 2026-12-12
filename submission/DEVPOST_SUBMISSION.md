# Devpost submission text

Paste each section into the matching Devpost field. Category: **Developer Tooling & Host Tools**.
All results below are real; the holdout results were filled in after the runs were imported.

---

## Project title

QNX ChangeGuard: Predict, Validate & Explain

## Tagline

Know the restart impact of a QNX SLM configuration change before you deploy, and check the prediction on a real QNX 8.0 target.

## Inspiration

On QNX, the System Launch and Monitor (SLM) starts and restarts services along the dependencies declared in
its XML configuration. Changing one attribute, `state="stateless"` to `state="session"`, can mean that
restarting a logging service also stops an alarm path. In a medical device, a car or a robot cell, that is the
kind of change you want a reviewer to see before it ships, not after.

When I read the SDP 8.0 `slm` and `slmctl` pages closely, I found that most of the behaviour is documented, but
not all of it: what a plain `restart` does to stateless dependents, what `-s` changes, and what the default
`depend` state is are left open. Most configuration tools would quietly pick one interpretation. I wanted a
tool that says which parts of its prediction are documented, which are conditional, and then goes and checks
them on a real QNX target.

## The problem

SLM configurations are reviewed as XML diffs. A reviewer sees that an attribute changed, but not which services
will now go down together when something restarts, or which part of that answer depends on behaviour the
documentation does not pin down. The result is that dependency changes reach targets without anyone having
predicted their restart impact, and nobody can say how far a prediction can be trusted.

## What it does

ChangeGuard is a host-side developer tool for QNX SDP 8.0 with a web dashboard, a CLI and a GitHub Action.

- **Configuration review.** Parses two SLM configurations securely, explains every change at field level, rates
  its significance and links it to the dependency path it affects. It reports invalid configurations, circular
  dependencies and constructs it does not model.
- **Service architecture.** An interactive dependency graph that separates session and stateless edges and
  animates the propagation path of a simulated `slmctl restart` or `stop`.
- **Impact prediction.** For any component and documented operation (`restart`, `stop`, with or without `-s`),
  it gives a *certain* set and a *possible* set of affected components, with the dependency path and the open
  documentation question behind each possible one. A what-if simulator applies hypothetical edits to a copy.
- **Runtime validation.** Imports evidence bundles captured on a real QNX 8.0 target by the scripts in the
  repository, and compares them component by component with the prediction: confirmed, unexpected, missed,
  resolved or inconclusive.
- **Experiment matrix and findings.** Shows every planned experiment with the prediction recorded before it ran,
  what QNX actually did across repeated runs, and every place where the evidence contradicted the model. All
  model versions stay selectable, so each discrepancy can be reproduced.
- **Engineering assistant.** Rule-based, cited answers to questions such as "why is this component affected?",
  with a dependency-path diagram and links to the QNX documentation, configuration lines and experiments.
- **CI.** `changeguard review` and the GitHub Action fail a pull request on configurable checks such as an
  increased restart impact or new configuration errors, and write a Markdown review to the job summary.

## How I built it

- **Backend:** Python 3.11, FastAPI, NetworkX. XML parsing uses expat with defusedxml protections; SLM's
  undeclared `SLM:` prefix needs namespaces turned off. SQLite stores analyses and imported evidence.
- **Frontend:** React, TypeScript, Tailwind CSS, React Flow and Recharts, with light, dark and hybrid themes.
- **QNX side:** native C demonstration services compiled with `qcc` from QNX SDP 8.0, which use QNX message
  passing (`name_attach`, `name_open`, `MsgSend`, `MsgReceive`). An on-target experiment script runs them
  under a separate `slm -n /dev/slm-changeguard` instance, executes one allowlisted `slmctl` operation, samples
  `slmctl -v` before and after until the subsystem is stable, and writes raw output with timestamps and the
  configuration's SHA-256. A host script builds, deploys over SSH, runs the experiments and pulls the results.
- **Tests:** pytest for the analysis engine, evidence import, validation and API; vitest for the frontend;
  GitHub Actions CI.

## QNX-specific technology

- QNX SDP 8.0 toolchain (`qcc`, x86_64 target) for five medical-equipment, seven mixed-chain and eight
  robot-cell demonstration services.
- QNX 8.0 target (QNX Toolkit VirtualBox image) running `slm` and `slmctl` from the SDP.
- An isolated SLM instance with its own control path, so no real system service is ever touched; the script
  refuses to start if that path already exists, and accepts only `restart` or `stop` on `cg_*` components.
- The prediction model implements the documented SLM semantics: session vs stateless `depend`, the
  four-step `slmctl restart` order, `-s`, circular dependency errors, `SLM:waitfor`, `SLM:repair` and more.
  Everything it could not verify from the documentation is marked as an open question.

## Architecture

Host: SLM XML → secure parser → configuration model → diff and dependency graph → impact model (v1, v2, v3)
→ validation against evidence → explanations, reports and CI checks, served by a local FastAPI API to the React
dashboard. Target: C services + isolated `slm` + experiment script → raw evidence → host import → evidence
bundle. The API binds to 127.0.0.1 and has no endpoint that reaches a target. A diagram is in
`docs/ARCHITECTURE.md`.

## Experimental method

Every experiment condition is defined in `qnx/experiments/plan.tsv` and its prediction is recorded in an
append-only file before it runs. Each condition runs three times from a freshly started subsystem. A run
captures the QNX version, the `slm` build information, the configuration fingerprint, the exact command and
its exit status, process IDs before and after, service lifecycle events and timings. Predictions are compared
per component per run. Conditional predictions are reported separately and never counted as correct.

## Results

All results come from one QNX 8.0 virtual target, recorded 11–12 December 2026.

- **30 development runs** (42 with the holdout): 10 conditions on three configurations (the medical baseline, its update and a
  mixed session/stateless chain), each repeated three times. All three repeats behaved the same in every
  condition.
- **Discovery 1 (E2):** `slmctl restart -s cg_logger` restarted all four stateless dependents of the logger.
  My original model (v1) had read `-s` as "leave stateless dependents alone" and predicted they would keep
  running: four unexpected components in each of the three runs. A plain `restart` (E1) left them running,
  as predicted.
- **Model v2** made those components *possible* for `restart -s`. A follow-up programme on two more
  configurations confirmed v2 for every restart condition and for plain `stop`.
- **Discovery 2 (E6b, E6d):** `stop -s` also stopped stateless dependents, which v2 still predicted would keep
  running. I had deliberately not extended the `restart -s` result to `stop -s` without evidence, and the
  evidence showed it behaves the same way on this target.
- **Model v3** (current) makes `stop -s` stateless dependents *possible* too.
- **Counts on the development runs**, per component per run. "Exact" means a firm affected or unaffected
  prediction:
  - v1: 78 exact predictions correct, 48 wrong.
  - v2: 78 correct, 21 wrong.
  - v3: 78 correct, 0 wrong, with 96 left conditional.

  v3 was built from these runs, so its zero is not validation. That is what the holdout is for.
- **Holdout (E9a–E9d), 12 more runs:** a robot-cell configuration v3 had never seen, with branching, mixed
  dependencies, multiple prerequisites and an independent control service. I froze v3's predictions and pushed
  them before running anything. Result: v3 made **no wrong firm prediction** (72 correct, 0 wrong), with 24
  component-runs left conditional, which I don't count as correct. On the same runs v2 would have been wrong 6
  times (`stop -s` again) and v1 12 times. A simple observed rule (session edges always propagate, stateless
  edges only with `-s`) was right in all 96 component-runs. That brings the total to **42 real runs on four
  configurations, 14 conditions**.

These are discrepancies with my reading of the documentation, observed on one target and build. I am not
claiming they are QNX defects, that they hold for every configuration or version, or that they say anything
about production safety or real-time behaviour.

## Model evolution and what makes it different

What I am proudest of is that ChangeGuard was wrong in public, twice, and the tool shows it. The
*Experimental findings* view lists each contradiction with the original prediction, the raw QNX output, the
revised prediction and the limits of the evidence, and you can switch any run between models v1, v2 and v3
to reproduce what each would have said. The model was refined only as far as the evidence supported:
"possible", not "certain", because three configurations on one target do not make a rule.

I don't know of another SLM configuration tool that separates documented behaviour, conditional predictions,
open questions and experimentally observed behaviour, or that tests its own predictions against a real target
and keeps the history.

## Impact

Any team that ships QNX systems with SLM, whether in automotive, medical, industrial automation or robotics,
reviews configuration changes. ChangeGuard turns "an attribute changed" into "these services will now go down
together, here is the path, here is how sure we are", and can block that change in CI. The experiment kit lets
a team check the uncertain cases on its own target and build instead of relying on anyone's reading of the
documentation, including mine.

## Challenges

- **No QNX host on my Mac.** SDP 8.0 supports Linux and Windows x86_64 hosts only, so I built the host tool on
  macOS and ran every QNX step on a Windows laptop with the QNX Toolkit VirtualBox target, moving the evidence
  across by hand.
- **Undeclared XML prefix.** SLM files use an `SLM:` prefix without a namespace declaration, which standard
  namespace-aware parsers reject. I parse with namespaces off and keep the defusedxml protections.
- **Not papering over the documentation.** The hardest part was resisting a confident answer where the
  documentation has none, and designing experiments that could actually prove my model wrong.

## Accomplishments

- 42 real QNX 8.0 runs, 12 of them an independent holdout, with predictions recorded before the runs, and no run discarded.
- Two genuine discrepancies found and corrected, with every model version still reproducible.
- A complete, tested host tool that a judge can run without QNX, a licence or any paid service.

## What I learned

How SLM actually orders a restart; how much of a platform's behaviour lives in the gaps between documentation
pages; and that recording a prediction before running an experiment is what makes the result worth anything.

## How I used AI

I built ChangeGuard with Claude Code, an AI coding assistant, as a pair programmer. I set the goals, the
engineering rules and the architecture. I made the decisions about the model and the experiments, and I ran
every QNX step myself: installing SDP 8.0, the VM, building with `qcc` and running the experiments on my own
target. Much of the code and documentation was written with the assistant and reviewed and tested by me.
Every runtime result in the repository comes from my QNX target; none was generated.

Inside the application, the engineering assistant is **rule-based**: its answers are computed from the
analysis, the dependency graph, the documentation references and the evidence. An LLM can optionally
rephrase an answer. That is off by default, needs the operator to enable it, and needs explicit consent on
each request before any configuration content leaves the machine. It can never change a calculation, and it
has only been tested with a fake client.

## What's next

- Run the remaining planned experiments: E7, the default `depend` state, and E8, the `stop` wording.
- Repeat the programme on real hardware such as a Raspberry Pi with QNX 8.0, and on other SDP builds.
- Model more of SLM: `SLM:waitfor` timing, `SLM:repair` and modules.
- Package the CLI for PyPI and publish the Action on the GitHub Marketplace.

## Known limitations

- Runtime evidence comes from one QNX 8.0 virtual target, one `slm` build and four configurations (42 runs).
- v3 passed the holdout partly by leaving some outcomes *possible*; the stricter observed rule is not yet the
  model.
- E7 and E8 were not run, so the default `depend` state is still unresolved and modelled both ways.
- ChangeGuard predicts dependency propagation, not timing, resource use or real-time behaviour.
- The optional LLM rephrasing has only been tested with a fake client.
- The live experiment trigger is never exposed by the server; experiments run from the command line only.

## Built with

QNX SDP 8.0, qcc, QNX slm and slmctl, C, Python, FastAPI, NetworkX, defusedxml, SQLite, React, TypeScript,
Tailwind CSS, React Flow, Recharts, Vite, pytest, vitest, GitHub Actions.

## Links

- Repository: https://github.com/Alvina-Arshad/QNX-ChangeGuard
- Codelab (Best Codelab/Tutorial): https://alvina-arshad.github.io/QNX-ChangeGuard/ *(live once GitHub Pages is published)*
- Demo video: *(YouTube link, to be added after upload)*
