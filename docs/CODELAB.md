---
layout: codelab
title: "From Configuration Changes to Restart Impact: A Practical Guide to QNX 8.0 SLM Dependency Analysis"
permalink: /
---

# From Configuration Changes to Restart Impact: A Practical Guide to QNX 8.0 SLM Dependency Analysis

A hands-on tutorial for engineers who maintain QNX 8.0 systems started by the **System Launch and Monitor**
(SLM). You will read SLM configurations the way `slm` does, predict what a restart takes down, review a
configuration change like a CI gate, and then check those predictions against a real QNX 8.0 target. Along
the way you will see a prediction model being proved wrong by real evidence, refined, and tested again on a
configuration it had never seen.

The tool used throughout is **QNX ChangeGuard**, an open-source host tool (Apache-2.0):
<https://github.com/Alvina-Arshad/QNX-ChangeGuard>. Every output and result in this tutorial was produced by
running the commands shown. Where something has not been verified, the text says so.

<p class="cta">
  <a class="btn primary" href="#learning-objectives">Start codelab</a>
  <a class="btn" href="https://qnx-changeguard.onrender.com">Open live application</a>
  <a class="btn" href="https://github.com/Alvina-Arshad/QNX-ChangeGuard">View GitHub repository</a>
</p>

*The live application is a read-only public demo of ChangeGuard on a free hosting plan: the first visit after a
pause can take about a minute to load. It shows the same 42 real runs; evidence import is disabled there, and
anything you upload is visible to other visitors. For your own configurations, install it locally (Part 3).*

> **You can follow this page without running anything.** Parts 1–5 and 10–12 need only a Mac, Linux or Windows
> machine with Python 3.11. Part 6 needs a QNX 8.0 target. Its real results are committed to the repository, so
> Parts 7–9 work without one.

**At a glance: what this tutorial is built on**

| Evidence base | Details |
|---|---|
| **42 real runtime experiments** | Run on a QNX 8.0 target: 14 conditions × 3 runs on 4 configurations, each with PIDs before and after, lifecycle logs, exit codes and the configuration hash ([`evidence/`](https://github.com/Alvina-Arshad/QNX-ChangeGuard/tree/main/evidence)). |
| **3 prediction model versions** | v1 (the original reading of the documentation), v2 (after E2 contradicted it), v3 (after E6b/E6d). All three remain runnable, so every discrepancy stays reproducible. |
| **12 independent holdout runs** | On a configuration none of the models had seen, with predictions frozen before the runs. v3 made 72 correct and 0 wrong **firm** predictions (*will go down* / *keeps running*); its 24 **conditional** predictions (*possible*) are counted separately, never as correct. v2 would have made 6 wrong firm predictions, v1 12. |

These results come from one virtual target and one `slm` build. They describe that target and those
configurations, not QNX in general, and say nothing about production safety or real-time behaviour.

**Contents**

- [Learning objectives](#learning-objectives) · [Prerequisites](#prerequisites)
- [Part 1: SLM fundamentals](#part-1-slm-fundamentals)
- [Part 2: Session and stateless dependencies](#part-2-session-and-stateless-dependencies)
- [Part 3: Install ChangeGuard](#part-3-install-changeguard)
- [Part 4: Exercise: compare two configurations](#part-4-exercise-compare-two-configurations)
- [Part 5: Exercise: predict restart impact](#part-5-exercise-predict-restart-impact)
- [Part 6: Run a real experiment on QNX 8.0](#part-6-run-a-real-experiment-on-qnx-80)
- [Part 7: Experimental discoveries](#part-7-experimental-discoveries)
- [Part 8: Refining the prediction model](#part-8-refining-the-prediction-model)
- [Part 9: Independent holdout validation](#part-9-independent-holdout-validation)
- [Part 10: CI/CD integration](#part-10-cicd-integration)
- [Part 11: Knowledge check](#part-11-knowledge-check)
- [Part 12: Final challenge](#part-12-final-challenge)
- [Troubleshooting](#troubleshooting)
- [References](#references)

## Learning objectives

By the end you will be able to:

1. Explain what `SLM:depend state="session"` and `state="stateless"` mean for a stop or restart.
2. Predict, for a given `slmctl stop|restart [-s]`, which components are **certainly**, **possibly** or
   **not** affected, and give the dependency path for each.
3. Review a configuration change for restart impact before deploying it, locally and in CI.
4. Build native demonstration services with the QNX toolchain and run a controlled experiment on an
   **isolated** SLM instance, without touching the system's own `/dev/slm`.
5. Compare predictions with runtime evidence, recognise a genuine discrepancy, and refine a model without
   over-generalising: one factor at a time, predictions recorded first, a holdout configuration to test the result.

## Prerequisites

| For | You need |
|---|---|
| Parts 1–5, 7–12 | Python 3.11+, Git. Node.js 22 only if you want the web UI. No QNX software, no paid service. |
| Part 6 (optional) | QNX SDP 8.0 (free non-commercial licence from [qnx.com/getqnx](https://www.qnx.com/getqnx)) on an x86_64 **Linux or Windows** host, a QNX 8.0 virtual target (QNX Toolkit VirtualBox/VMware target, or a `mkqnximage` QEMU image) and root SSH access to it. SDP 8.0 host tools do not run on macOS. |
| Background | Basic shell and XML. No prior SLM experience. |

Time: about 60 minutes for the host-only parts, plus about 45 minutes for Part 6 once a target is set up.

## Part 1: SLM fundamentals

> 📖 **Reading**: no software needed.


SLM starts the processes of a QNX system in dependency order, waits until each is ready, and stops or restarts
them on request. Its configuration is an XML file with a root `SLM:system` and one `SLM:component` per process.
This is a component from the tutorial's demonstration subsystem, five synthetic medical-equipment services
([`qnx/configs/baseline.xml`](https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/qnx/configs/baseline.xml)):

```xml
<SLM:component name="cg_alert">
    <SLM:command>/data/changeguard/bin/cg_alert</SLM:command>
    <SLM:args>-n cg_alert -s cg_processor</SLM:args>
    <SLM:priority>18r</SLM:priority>
    <SLM:depend state="session">cg_processor</SLM:depend>
    <SLM:depend state="stateless">cg_logger</SLM:depend>
    <SLM:waitfor wait="pathname" polltime="100:5000">/dev/name/local/cg_alert</SLM:waitfor>
    <SLM:repair>restart</SLM:repair>
</SLM:component>
```

| Element | Meaning (QNX SDP 8.0 `slm` reference) |
|---|---|
| `SLM:command`, `SLM:args` | what to start (the command is mandatory) |
| `SLM:priority` | priority and policy, e.g. `18r` = 18, round-robin |
| `SLM:depend` | a prerequisite that must be running first; `state` decides what happens when it stops |
| `SLM:waitfor wait="pathname"` | the component counts as ready once this path exists |
| `SLM:repair` | what SLM does if the process dies (not modelled here) |

The control utility is `slmctl`. Its `restart` is documented as a four-step sequence: **stop the component's
dependents, stop the component, start it, then start the dependents that can be started.** `-s` means
"ignore any stateless dependencies when stopping components". Two facts are easy to miss:

- **Editing the XML restarts nothing.** `slm` reads its configuration at startup. Impact only happens when
  someone runs `slmctl stop|restart`, or when SLM restarts a crashed component.
- **`slm -n <path>` selects the control path.** This is how the experiments in Part 6 run a private SLM
  instance at `/dev/slm-changeguard` without touching the system's `/dev/slm`.

## Part 2: Session and stateless dependencies

> 📖 **Reading**: no software needed.


| `state` | Documented behaviour when the prerequisite is stopped or restarted |
|---|---|
| `session` | SLM **first stops the dependent**. It is started again afterwards if it can start. |
| `stateless` | The dependent is **unaffected**. It only needed the prerequisite to start. |
| *(missing)* | Not documented. ChangeGuard reports it as an open question (`Q-DEFAULT-STATE`). |

The arrows in this tutorial point from a dependent to its prerequisite (`cg_alert → cg_logger`), as in the XML.
A restart propagates the other way, from the prerequisite to its dependents.

**Why this is subtle.** If stateless dependents were always unaffected, the `-s` flag ("ignore any stateless
dependencies when stopping") would have nothing to do. The documentation therefore leaves two readings open:

1. "Leave stateless dependents alone" (`-s` changes nothing in practice).
2. "Ignore the *stateless marking*", i.e. treat those edges like normal dependencies.

Hold that thought. Part 7 settles it for one target, with evidence.

**Preview: what our tested target did.** The diagram below shows a mixed configuration
([`mixed.xml`](https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/qnx/configs/mixed.xml)) and the outcome of
restarting `cg_hub` with and without `-s`. Switch between the two commands to compare.

<div class="dep-demo" id="dep-demo" markdown="1">

*Observed on our tested QNX 8.0 target (one VirtualBox VM, `slm` TAGID `QNXOS_800-135`), experiments E5a and E5b,
3 runs each with identical outcomes. This illustrates observed behaviour on that target, not documented or
universal QNX behaviour.*

| Component | Edge to its prerequisite | `restart cg_hub` (E5a) | `restart -s cg_hub` (E5b) |
|---|---|---|---|
| `cg_sess_a` | session → `cg_hub` | restarted | restarted |
| `cg_sess_b` | session → `cg_sess_a` | restarted | restarted |
| `cg_sess_stl` | stateless → `cg_sess_a` | kept running | restarted |
| `cg_stl_a` | stateless → `cg_hub` | kept running | restarted |
| `cg_stl_sess` | session → `cg_stl_a` | kept running | restarted |
| `cg_control` | none (control) | kept running | kept running |

</div>

## Part 3: Install ChangeGuard

> 🖥️ **Host only**: no QNX needed.


```sh
git clone https://github.com/Alvina-Arshad/QNX-ChangeGuard.git && cd QNX-ChangeGuard
sh scripts/setup.sh        # Python venv + backend + frontend build (see the README for the manual steps)
. .venv/bin/activate
changeguard serve          # http://127.0.0.1:8000 (API docs at /api/docs)
```

The server binds to `127.0.0.1` only. Parsing never executes anything from an uploaded file. XML is parsed
with `defusedxml`, and entity tricks are rejected:

```sh
changeguard check examples/scenarios/06-external-entity/updated.xml   # exit 1, XML_ENTITY_FORBIDDEN
```

## Part 4: Exercise: compare two configurations

> 🖥️ **Host only**: no QNX needed.


`updated.xml` is a realistic change to the same subsystem: two dependencies tightened from stateless to session,
a priority raised, a sensor rate doubled and a repair backoff added.

```sh
changeguard check qnx/configs/baseline.xml        # valid (5 components, 1 modules, sha256=71e62054e80d)
changeguard review qnx/configs/baseline.xml qnx/configs/updated.xml; echo "exit=$?"
```

Real output (shortened):

```text
QNX ChangeGuard review: FAIL
Checks:
  [PASS] invalid
  [FAIL] impact-increase
         - cg_logger: certain 0 → 2, possible 4 → 2
  [WARN] dependency-change (advisory)
         - cg_alert → cg_logger changes from stateless to session: this changes whether cg_alert is stopped
           when cg_logger is stopped or restarted.
Changes (5):
  high   modified cg_alert depend.state: target=cg_logger, state=stateless -> target=cg_logger, state=session
  high   modified cg_sensor priority: raw=20f, value=20, policy=FIFO -> raw=22f, value=22, policy=FIFO
  ...
exit=1
```

The line to notice is `cg_logger: certain 0 → 2`. After this change, restarting the logger **certainly** takes
down `cg_alert` and `cg_display`, the alarm path. A diff of the XML shows one changed word; the review explains
its consequence.

In the UI (your local install, or the [live application](https://qnx-changeguard.onrender.com) without installing
anything), select **Load demonstration pair**, then open **Overview** and **Configuration review**:

![Overview of the demonstration change](images/01-overview.png)

![Configuration review: side-by-side XML and field-level changes](images/02-configuration-review.png)

## Part 5: Exercise: predict restart impact

> 🖥️ **Host only**: no QNX needed.


```sh
changeguard impact qnx/configs/updated.xml cg_logger
```

ChangeGuard reports three outcome classes, never a single guess:

| Outcome | Meaning |
|---|---|
| `certain` | reached from the target through `session` edges only. Documented to go down. |
| `possible` | reached only through an edge whose behaviour the documentation leaves open. Shown with the exact condition and question id. |
| `unaffected` | no dependency path to the target. |

For `updated.xml`, `cg_alert` and `cg_display` are `certain` (session path), and `cg_processor` and `cg_sensor`
are `possible`, tagged `Q-STATELESS-NO-S`.

**Try it yourself:** predict `slmctl "restart -s cg_logger"` on `baseline.xml` *before* running the command
below. Write your answer down; Part 7 uses it.

```sh
changeguard impact qnx/configs/baseline.xml cg_logger -s --model 1    # the original model's answer
```

<details markdown="1"><summary>Solution: what the models predict</summary>

In `baseline.xml` all four other services depend on `cg_logger` only through `stateless` edges
(`cg_display` reaches it through `cg_alert`, also stateless).

- **Model v1** (reading 1 from Part 2): `-s` leaves stateless dependents alone, so `cg_alert`, `cg_display`,
  `cg_processor` and `cg_sensor` are all **unaffected**; only `cg_logger` restarts.
- **Model v3** (current): all four are **possible**, each with the condition "only if `restart -s` stops
  stateless dependents" and the experiments that observed it.

If you chose reading 2, you predicted that all four restart. Part 7.1 shows what the real target did.
</details>

The **Service architecture** screen ([live application](https://qnx-changeguard.onrender.com/architecture)) shows the same prediction on the dependency graph. Solid red borders will
stop; dashed borders may stop; each affected service lists its dependency path:

![Service architecture with a simulated restart of cg_logger](images/03-service-architecture.png)

The **Impact simulator** ([live application](https://qnx-changeguard.onrender.com/simulator)) lets you change one dependency hypothetically and see the blast radius change, without
modifying the stored configuration.

## Part 6: Run a real experiment on QNX 8.0

> 🎯 **QNX target required**: QNX SDP 8.0 on an x86_64 Linux/Windows host and a QNX 8.0 target.


*Skip to Part 7 to use the committed results instead.*
Full setup steps, including the Windows host used for this tutorial: [QNX_SETUP.md](https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/docs/QNX_SETUP.md) and
[EXPERIMENTS.md](https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/docs/EXPERIMENTS.md).

### 6.1 A service that SLM can wait for

[`qnx/services/cg_node.c`](https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/qnx/services/cg_node.c)
uses QNX naming and message passing:

```c
name_attach_t *attach = name_attach(NULL, g_name, 0);   /* creates /dev/name/local/<name> */
rcvid_t rcvid = MsgReceive(attach->chid, &msg, sizeof msg, NULL);
if (msg.pulse.code == _PULSE_CODE_DISCONNECT) ConnectDetach(msg.pulse.scoid);
coid = name_open(g_server, 0);                           /* client side */
MsgSend(coid, &req, sizeof req, &rep, sizeof rep);
```

The name only appears once the service is ready, so `waitfor wait="pathname"` on `/dev/name/local/<name>` is a
true readiness signal. Each service also writes its own lifecycle log (`START`, `READY`, `STOP signal=15`,
`SERVER_LOST` …), a second source of evidence that does not depend on SLM.

### 6.2 Build and run

```sh
source ~/qnx800/qnxsdp-env.sh            # Windows: C:\Users\<you>\qnx800\qnxsdp-env.bat, then Git Bash
export CG_TARGET=root@192.168.56.101     # your target's address
qnx/scripts/run_experiments.sh E1 E2     # builds with qcc, deploys, runs 3 repetitions of each
```

On a **Windows** host (the setup used for every result in this tutorial), open **Command Prompt**, load the SDP
environment and start Git Bash *from that same window*, so that `qcc` and `make` stay on the `PATH`:

```bat
C:\Users\<you>\qnx800\qnxsdp-env.bat
"C:\Program Files\Git\bin\bash.exe"
```

Then, in Git Bash:

```sh
cd /c/Users/<you>/QNX-ChangeGuard
export CG_TARGET=root@192.168.56.101     # the VM's host-only address
qnx/scripts/run_experiments.sh E1 E2
```

For each run the target script:

1. starts its **own** `slm -n /dev/slm-changeguard` with the configuration
2. waits until `slmctl "active -v"` is unchanged for several samples
3. records state and PIDs
4. performs exactly **one** allowlisted `slmctl stop|restart [-s] <component>`
5. waits until stable again, then records state and PIDs again
6. shuts its private SLM down

It refuses any other operation, any component outside the demonstration subsystem, and any configuration path
that is not a bare file name. On the host, the raw output is converted into JSON evidence bundles. Each one
carries the configuration sha256, the exact command, its exit code, timestamps, PIDs and lifecycle events.

### 6.3 Validate

```sh
changeguard evidence validate evidence/E1-r1-20261211T225501Z.json
```

Each component gets a verdict: `confirmed`, `unexpected`, `missed`, `resolved_affected` or `resolved_unaffected`
(for `possible` predictions), or `inconclusive` if slmctl and the service's own log disagree.

## Part 7: Experimental discoveries

> 📖 **Reading / host only**: uses the real results committed to the repository.


All results below are real and committed in
[`evidence/`](https://github.com/Alvina-Arshad/QNX-ChangeGuard/tree/main/evidence). They were obtained on one
QNX 8.0.0 x86_64 VirtualBox target (slm `TAGID=QNXOS_800-135`), 3 runs per condition. Every run exited 0 and
was stable before and after the command.

### 7.1 The first surprise (E1, E2)

| Experiment | Command (baseline.xml) | The four stateless dependents |
|---|---|---|
| E1 | `restart cg_logger` | **kept running**, same PIDs, 3/3 runs. They logged `LOGGER_LOST` and reconnected. |
| E2 | `restart -s cg_logger` | **all restarted**, new PIDs, `STOP signal=15` in their own logs, 3/3 runs |

Compare that with your answer from Part 5. The original model (v1) took reading 1 ("leave them alone") and
predicted that all four keep running:

```sh
changeguard evidence validate evidence/E2-r1-20261212T121025Z.json --model 1
```

```text
RUNTIME experiment E2-r1-20261212T121025Z: slmctl "restart -s cg_logger": DISCREPANCIES (prediction model v1)
  unexpected           cg_alert       predicted=unaffected observed=restarted
                        slmctl: PID 13226015 before, 14729247 after.
                        lifecycle: STOP (signal=15) then START with PID 14729247.
  ...
```

Before blaming the model, rule out the experiment: same configuration hash on host and target, exact command
recorded (`slmctl -n /dev/slm-changeguard restart -s cg_logger`, exit 0), stable before and after, and a control
(E1) that was able to observe "kept running". All of these held.

### 7.2 A controlled follow-up programme (E3–E6d)

One surprising result proves little, so the next experiments varied **one factor at a time**: configuration,
the `-s` flag, and stop versus restart. A new configuration,
[`mixed.xml`](https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/qnx/configs/mixed.xml), puts every kind
of chain behind one target, plus an independent `cg_control` that must never change. Every prediction was
recorded with `changeguard experiments preregister` before the runs.

| Id | Configuration · command | Affected 3/3 | Kept running 3/3 |
|---|---|---|---|
| E3 | updated · `restart cg_logger` | logger, alert, display | sensor, processor |
| E4 | updated · `restart -s cg_logger` | all five | — |
| E5a | mixed · `restart cg_hub` | hub, sess_a, sess_b | sess_stl, stl_a, stl_sess, control |
| E5b | mixed · `restart -s cg_hub` | all six chain components | control |
| E6a | baseline · `stop cg_logger` | logger | the other four |
| E6b | baseline · `stop -s cg_logger` | all five | — |
| E6c | mixed · `stop cg_hub` | hub, sess_a, sess_b | the rest |
| E6d | mixed · `stop -s cg_hub` | all six chain components | control |

One rule (called R1 below) describes all 30 runs on this target:

- **Session edges are always followed.**
- **Stateless edges are followed only with `-s`, for `stop` and `restart` alike.** This holds even where the
  prerequisite is itself restarted as a dependent (`cg_sess_stl` kept running in E5a).
- **`stop` affects exactly the components the matching `restart` does.**

That is reading 2 from Part 2. It describes what this SLM build did with these configurations. It does not
establish what SLM guarantees, and it is **not** a QNX defect report: the documentation's wording supports both
readings.

![Experiment matrix with every condition and component](images/05-experiment-matrix.png)

## Part 8: Refining the prediction model

> 🖥️ **Host only**: no QNX needed.


ChangeGuard keeps every model version callable, so each discrepancy stays reproducible from the unchanged
evidence (`--model 1|2|3`, or the version switch in the UI).

| Version | Reading of `-s` for stateless dependents | Derived from | Firm predictions on E1–E6d (correct · wrong) |
|---|---|---|---|
| v1 | unaffected (certain), stop and restart | documentation only | 78 · **48** |
| v2 | `restart -s`: possible; `stop -s`: unaffected | E2 | 78 · **21** |
| v3 (current) | `restart -s` and `stop -s`: possible | E2, E4, E5b, E6b, E6d | 78 · 0 |

Counts are per component per run (174 observations). Only firm predictions (*will go down* / *keeps running*)
are counted as correct or wrong. *May go down* predictions are counted separately and **never** as correct.

Three lessons from this table:

1. **Do not swap one certainty for another.** v2 and v3 say *possible*, not *certain*, because a few
   configurations on one target cannot establish a rule.
2. **Do not extrapolate.** v2 changed `restart -s` only. `stop -s` got its own experiments (E6b, E6d) before v3
   changed it. Holding back was right even though extrapolating would have given the right answer: the change is
   now backed by evidence, not by an assumption.
3. **Being right on your own training data is not validation.** v3 has 0 wrong *by construction*, because it was
   derived from these runs. It is also less committal: 96 of its 174 predictions are *possible*. The honest test
   is Part 9.

![Model evolution: every version, development versus holdout](images/06-model-evolution.png)

## Part 9: Independent holdout validation

> 📖 **Reading / host only**: uses the real results committed to the repository.


Before any holdout run, model v3 was frozen and its predictions were recorded (commit `932be66`) for a
configuration written after v3 and used for nothing else:
[`holdout.xml`](https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/qnx/configs/holdout.xml), a synthetic
industrial robot cell.

```text
cg_rb_motion    -session->   cg_rb_bus          cg_rb_planner -session-> cg_rb_motion, -stateless-> cg_rb_vision
cg_rb_safety    -session->   cg_rb_bus          cg_rb_gripper -session-> cg_rb_vision
cg_rb_vision    -stateless-> cg_rb_bus          cg_rb_hmi     -stateless-> cg_rb_planner, -session-> cg_rb_safety
cg_rb_telemetry (no dependency: control)
```

Four conditions on `cg_rb_bus` (E9a restart, E9b restart -s, E9c stop, E9d stop -s), 3 runs each. Recorded
predictions:

- **v3:** motion, safety, planner, hmi *certain*; vision, gripper *possible*; telemetry *unaffected*, in all four
  conditions.
- **Rule R1** (the exact rule from Part 7, recorded alongside): vision and gripper keep running without `-s`
  and go down with `-s`.
- **v2** differs only for `stop -s`: vision and gripper *unaffected*.

<!-- HOLDOUT-RESULTS -->
**Results (2026-12-12, 12 runs, all exit 0, all three repeats identical in every condition).** QNX did what R1
predicted. Motion, safety, planner and hmi went down in all four conditions. Vision and gripper kept running
with plain `restart`/`stop` and went down with `-s`. Telemetry, the control, was never touched. Counted per
component per run:

| Model | Firm predictions correct | Firm predictions wrong | Conditional (not counted as correct) |
|---|---|---|---|
| v1 (original) | 72 | 12 (E9b, E9d: vision, gripper) | 12 |
| v2 | 72 | 6 (E9d: vision, gripper) | 18 |
| **v3 (current, frozen)** | **72** | **0** | 24 |
| Rule R1 | 96 | 0 | — |

v3 made no wrong firm prediction on a configuration it had never seen; v2 would have been wrong for `stop -s`
again, and v1 for both `-s` conditions. Two caveats belong next to that result. v3 left vision and gripper as
*possible* in every condition (24 component-runs), so it was never wrong partly because it did not commit
there; R1 did commit and was right 96 of 96 times. And this is still one target with one `slm` build.
In the app: **Runtime validation → Experiment matrix → Model evolution**, and the E9 conditions
([open in the live application](https://qnx-changeguard.onrender.com/validation?tab=experiments)).
<!-- /HOLDOUT-RESULTS -->

## Part 10: CI/CD integration

> 🖥️ **Host only**: no QNX needed.


The CLI exits `0` when all blocking checks pass, `1` when a check fails and `2` on a usage error. You choose
which checks block:

```sh
D=examples/scenarios/09-medical-infusion-interlock
changeguard review $D/baseline.xml $D/updated.xml                                                      # exit 0
changeguard review $D/baseline.xml $D/updated.xml --fail-on invalid,impact-increase,ordering-weakened   # exit 1
```

The second command fails because the pump controller no longer waits for the dose-limit service
(`ordering-weakened`). The blast radius shrinks, but that does not make the change safer.

The repository is also a composite GitHub Action. In a repository that keeps SLM configurations under version
control:

<!-- {% raw %} -->
```yaml
- uses: Alvina-Arshad/QNX-ChangeGuard@main
  with:
    baseline: ${{ runner.temp }}/baseline.xml   # the file on the target branch
    updated: target/slm/system.xml               # the file in the pull request
    fail-on: invalid,new-errors,impact-increase
```
<!-- {% endraw %} -->

A complete workflow is in
[`examples/github-action/slm-review.yml`](https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/examples/github-action/slm-review.yml).
It writes the review to the job summary, so reviewers see the consequence of a dependency change next to the diff.

## Part 11: Knowledge check

> 📖 **Reading / host only**: uses the real results committed to the repository.


<details markdown="1"><summary>1. <code>cg_b</code> depends on <code>cg_a</code> with <code>state="session"</code>. You run <code>slmctl "restart cg_a"</code>. What happens to <code>cg_b</code>?</summary>

It is stopped before `cg_a` stops, and started again after `cg_a` is ready (the documented session behaviour).
</details>

<details markdown="1"><summary>2. You change one <code>&lt;SLM:depend&gt;</code> in the XML on a running target. Which components restart?</summary>

None. `slm` reads its configuration at startup; editing the file restarts nothing.
</details>

<details markdown="1"><summary>3. Why does ChangeGuard report some components as <em>possible</em> instead of picking an answer?</summary>

Because their outcome depends on a point the documentation leaves open (for example `Q-STATELESS-NO-S`). The
prediction names the condition and the question instead of hiding the uncertainty.
</details>

<details markdown="1"><summary>4. E2 contradicted model v1. Why was v2 not simply "with -s, stateless dependents are certainly affected"?</summary>

One configuration on one target cannot establish a rule, and the documentation's wording supports both readings.
v2 marks the outcome *possible* and cites the evidence.
</details>

<details markdown="1"><summary>5. v3 makes no wrong firm predictions on E1–E6d. Is it validated?</summary>

No. It was derived from those runs. Only predictions recorded before runs on a configuration that played no part
in deriving the model (the holdout, Part 9) test it independently. Also note that v3 commits to fewer firm
predictions.
</details>

<details markdown="1"><summary>6. Why does the experiment use <code>slm -n /dev/slm-changeguard</code>?</summary>

It runs a private SLM instance with its own control path, so the experiment never stops or restarts the system's
own services under `/dev/slm`.
</details>

## Part 12: Final challenge

> 🖥️ **Host only**: no QNX needed.


**Task.** Using only rule R1 from Part 7, predict the effect of each command on
[`mixed.xml`](https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/qnx/configs/mixed.xml):

1. `slmctl "restart cg_sess_a"`
2. `slmctl "restart -s cg_sess_a"`
3. `slmctl "stop -s cg_stl_a"`

Then compare with what ChangeGuard's current model says, and explain any difference in *kind* (certain versus
possible), not just in which components are listed.

<details markdown="1"><summary>Solution</summary>

The edges into these targets are `cg_sess_b -session-> cg_sess_a`, `cg_sess_stl -stateless-> cg_sess_a` and
`cg_stl_sess -session-> cg_stl_a`.

1. R1: `cg_sess_b` restarts (session); `cg_sess_stl` keeps running (stateless, no `-s`). `cg_hub`, `cg_stl_a`,
   `cg_stl_sess` and `cg_control` are not dependents and keep running.
2. R1: `cg_sess_b` and `cg_sess_stl` both restart (`-s` makes the stateless edge propagate).
3. R1: `cg_stl_sess` stops (session). Nothing else depends on `cg_stl_a`.

```sh
changeguard impact qnx/configs/mixed.xml cg_sess_a
changeguard impact qnx/configs/mixed.xml cg_sess_a -s
changeguard impact qnx/configs/mixed.xml cg_stl_a -s --operation stop
```

Model v3 agrees on which components are listed, but it reports `cg_sess_stl` as **possible** in 1 and 2: the
stateless outcome has been observed on one target, not documented, so v3 does not claim certainty. R1 is a
falsifiable hypothesis; v3 is the cautious engineering model. Neither has been run on these particular commands,
so neither prediction is verified.
</details>

**Going further:** run the optional experiments E7 (`Q-DEFAULT-STATE`: a `depend` without `state`) and E8
(`Q-STOP-WORDING`), or add your own configuration pair to `examples/scenarios/` with a `scenario.json`. It becomes
a regression test.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `pip install` fails with "requires a different Python" | ChangeGuard needs Python ≥ 3.11. Create the venv with `python3.11 -m venv .venv` (Windows: `py -3.11 -m venv .venv`). |
| `npm ci` or the build fails | Node ≥ 22.12 is required (`node -v`). The host tool works without the dashboard: the CLI needs only Python. |
| `changeguard serve` says the port is in use | Another server is on 8000. Stop it, or run `changeguard serve --port 8001`. |
| Dashboard says *Runtime validation pending* | No bundles imported in this database yet. Import `evidence/*.json` in **Runtime validation → Import**, or `POST` them to `/api/evidence`. |
| `changeguard check` exits `1` on your own file | The configuration has errors (shown with line numbers), e.g. `CIRCULAR_DEPENDENCY` or an entity declaration, which ChangeGuard never expands. Exit `2` means a usage or I/O error. |
| `run_experiments.sh`: `qcc: command not found` | The QNX environment is not loaded. Linux: `source ~/qnx800/qnxsdp-env.sh`. Windows: run `qnxsdp-env.bat` in Command Prompt, then start Git Bash from that window. |
| `run_experiments.sh`: SSH asks for a password or fails | Set `CG_TARGET=root@<target-ip>` and check `ssh $CG_TARGET uname -a` works. Use the VM's host-only address. |
| `cg_experiment.sh` refuses to start | `/dev/slm-changeguard` already exists from an interrupted run. Run `qnx/scripts/cg_cleanup.sh` on the target; it only stops the demonstration instance. |
| `slm: not found` on the target | The Toolkit image has no `slm`; `run_experiments.sh` copies `slm`/`slmctl` from your SDP to `/data/changeguard/bin` (see [QNX_SETUP.md](https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/docs/QNX_SETUP.md)). |
| `git pull` on the experiment host aborts: "untracked files would be overwritten" | Your local `evidence/raw` folders are also in the repository now. Move them aside (`mkdir -p ../evidence-backup && mv evidence/raw ../evidence-backup/`) and pull again. |

## References

- QNX SDP 8.0, `slm` utility reference: <https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slm.html>
- QNX SDP 8.0, `slmctl` utility reference: <https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slmctl.html>
- QNX Toolkit quickstart (VS Code, targets): <https://www.qnx.com/developers/docs/8.0/com.qnx.doc.qnxtoolkit.user_guide/topic/quickstart_guide.html>
- QNX Everywhere and QEMU target images: <https://www.qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti_qemu/getting_started.html>
- ChangeGuard research report (methodology, threats to validity, all results): [EXPERIMENTAL_FINDINGS.md](https://github.com/Alvina-Arshad/QNX-ChangeGuard/blob/main/docs/EXPERIMENTAL_FINDINGS.md)

**Limitations of everything above.** All runtime results come from one QNX 8.0 virtual target and one SLM build,
3 runs per condition. They describe that target and those configurations. They are not a statement about QNX in
general, and they say nothing about production safety or real-time behaviour.
