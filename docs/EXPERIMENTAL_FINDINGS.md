# Experimental findings: SLM dependency propagation on QNX 8.0

A small engineering investigation into how `slmctl stop` and `restart`, with and without `-s`, propagate through
`SLM:depend` edges. Its purpose is to test ChangeGuard's static predictions against a real QNX 8.0 target and
to refine the model only where evidence requires it.

**Status (2026-12-12).**

- **Run:** all ten core conditions, E1 to E6d, 3 runs each (30 runs), on one QNX 8.0 target. Every run exited 0
  and was stable before and after the command.
- **When:** E1 and E2 on 2026-12-11/12. E3 to E6 on 2026-12-12, 13:11–13:19 UTC, from ChangeGuard revision
  `d8dcf33`, after their predictions had been recorded and pushed.
- **Holdout:** E9a to E9d, 3 runs each (12 runs) on `holdout.xml`, run on 2026-12-12 after model v3's predictions
  were frozen. v3 made no wrong firm prediction (section 6.3). 42 runs in all, on four configurations.
- **Not run:** the optional E7 and E8.

Unexpected behaviour is reported as a discrepancy between ChangeGuard's reading of the documentation and what
one target did. It is **not** a QNX defect report. No finding here is extended beyond the tested configuration,
target and slm build.

## 1. Research questions

| Id | Question | Open documentation question |
|---|---|---|
| RQ1 | Does a plain `restart` stop dependents that reach the target only through `stateless` edges? | Q-STATELESS-NO-S |
| RQ2 | Does `restart -s` stop and restart those dependents? | Q-STATELESS-WITH-S |
| RQ3 | Do the E1/E2 observations still hold when the dependency structure changes (updated.xml)? | Q-STATELESS-NO-S, Q-STATELESS-WITH-S |
| RQ4 | Does propagation continue *beyond* a stateless boundary, in both orders (session→stateless and stateless→session)? | both |
| RQ5 | Do `stop` and `stop -s` propagate like `restart` and `restart -s`? | Q-STATELESS-STOP-S, Q-STOP-WORDING |

## 2. Documented semantics (QNX SDP 8.0)

- `SLM:depend state="session"`: when the prerequisite stops or restarts, slm first stops the dependent.
  `state="stateless"`: the dependent is unaffected
  ([slm reference](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slm.html)).
- `slmctl restart`: stop the dependents, stop the component, start it, then start the dependents that can be
  started. `-s`: "ignore any stateless dependencies when stopping components"
  ([slmctl reference](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slmctl.html)).
- **Not documented:**
  - whether a plain stop or restart considers stateless dependents (otherwise, why have `-s`?)
  - which of two readings of `-s` applies: "leave stateless dependents alone" or "ignore the stateless marking"
  - whether `stop -s` and `restart -s` treat stateless dependents the same way

## 3. Hypotheses (fixed before E3–E6 were run)

| Id | Hypothesis | Tested by | Falsified if |
|---|---|---|---|
| H1 | Session edges always propagate: every component that reaches the target through session edges only is stopped (and, for restart, started again). | E3, E4, E5a, E5b, E6c, E6d | any such component keeps its PID |
| H2 | Without `-s`, stateless edges do not propagate (the E1 observation generalises). | E3, E5a, E6a, E6c | a stateless-only dependent is stopped in a run without `-s` |
| H3 | With `restart -s`, stateless dependents are stopped and restarted (the E2 observation generalises). | E4, E5b | a stateless-only dependent keeps its PID under `restart -s` |
| H4 | Propagation stops where a stateless edge is not followed, and continues along the session edges behind it where it is followed. | E5a, E5b | `cg_stl_sess` behaves differently from `cg_stl_a` |
| H5 | `stop -s` treats stateless dependents as `restart -s` did in E2. ChangeGuard deliberately does **not** predict this: model v2 keeps "unaffected". | E6b, E6d | stateless dependents keep running under `stop -s` (H5 rejected, model v2 confirmed) |
| H6 | Nothing outside the dependency graph is touched. | `cg_control` in E5a–E6d | `cg_control` changes PID |

## 4. Test configurations

All are original synthetic configurations in [`qnx/configs/`](../qnx/configs). Each run embeds the exact XML
and its sha256 in the evidence bundle.

| File | sha256 (first 12) | Structure (dependent → prerequisite) |
|---|---|---|
| `baseline.xml` | `71e62054e80d` | sensor, processor, alert → logger: **stateless**. processor → sensor, alert → processor: session. display → processor, alert: stateless |
| `updated.xml` | `15bb1228f7b2` | as baseline, but alert → logger and display → alert are **session** |
| `mixed.xml` | `de5bea6ebc89` | target `cg_hub`. `sess_a` → hub session; `sess_b` → `sess_a` session (transitive); `sess_stl` → `sess_a` **stateless** (session then stateless); `stl_a` → hub **stateless**; `stl_sess` → `stl_a` session (stateless then session); `cg_control` independent |

## 5. Methodology

- **Isolation.** Each run starts its own slm with `slm -n /dev/slm-changeguard`. It never uses `/dev/slm`, and
  the target script only accepts allowlisted `cg_*` components and the operations `restart` and `stop`
  ([`cg_experiment.sh`](../qnx/scripts/cg_experiment.sh)).
- **Stable start.** Every run waits until all components are active and `slmctl "active -v"` is identical for 5
  consecutive samples, 200 ms apart, with a 30 s timeout. Then it records state, issues **one** `slmctl`
  command and waits for a stable state again. For `stop` this means unchanged output. It records the state again
  and then shuts the isolated slm down. Every run starts from a fresh slm instance.
- **Two independent observation sources.**
  - Process IDs from `slmctl "active -v"` before and after the command.
  - The services' own lifecycle log (START, READY, STOP with the signal, connection lost or connected), with
    realtime and monotonic timestamps.

  When the two disagree, or neither exists, the result is *inconclusive*.
- **Repetition.** Each condition runs at least 3 times. A failed or unstable run is kept and marked: its DONE
  file holds `exit=<code>` and its phases record `timeout`. Nothing is discarded.
- **Recorded per run.**
  - experiment and run id
  - `uname -a`, release and machine
  - slm build (`use -i`), and from E3 on the ChangeGuard git revision
  - configuration sha256 and target `cksum`
  - every command with its exit code and verbatim output
  - pre and post process IDs and states
  - timestamped lifecycle events
- **Predictions before execution.** `changeguard experiments preregister` wrote
  [`qnx/experiments/predictions.json`](../qnx/experiments/predictions.json) on 2026-12-12, with every model
  version's prediction for every condition. Re-running the command never rewrites an entry. E1 and E2 were
  recorded after their runs and are marked `recorded_after_runs`. The test suite checks that every recorded
  prediction is still reproduced exactly by the code.
- **Measured times.**
  - *slmctl command time*: the start and end of the `slmctl` command.
  - *recovery*: the last READY of an affected component after the command starts. Restart only. It is measured
    on a virtual machine and is not a real-time figure.

## 6. Predictions and results

Recorded predictions (model v2; v1 is shown where it differs). "—" means none.

| Id | Config | Command | Certain | Possible | v1 possible | Unaffected | Result |
|---|---|---|---|---|---|---|---|
| E1 | baseline | `restart cg_logger` | — | alert, display, processor, sensor | same | — | **3 runs**: only the logger restarted |
| E2 | baseline | `restart -s cg_logger` | — | alert, display, processor, sensor | — | — | **3 runs**: all five restarted |
| E3 | updated | `restart cg_logger` | alert, display | processor, sensor | same | — | **3 runs**: logger, alert, display restarted; sensor, processor kept running |
| E4 | updated | `restart -s cg_logger` | alert, display | processor, sensor | — | — | **3 runs**: all five restarted |
| E5a | mixed | `restart cg_hub` | sess_a, sess_b | sess_stl, stl_a, stl_sess | same | control | **3 runs**: hub, sess_a, sess_b restarted; sess_stl, stl_a, stl_sess and control kept running |
| E5b | mixed | `restart -s cg_hub` | sess_a, sess_b | sess_stl, stl_a, stl_sess | — | control | **3 runs**: all six restarted; control kept running |
| E6a | baseline | `stop cg_logger` | — | alert, display, processor, sensor | same | — | **3 runs**: only the logger stopped |
| E6b | baseline | `stop -s cg_logger` | — | — | same | alert, display, processor, sensor | **3 runs**: all five stopped. **Contradicts v1 and v2** |
| E6c | mixed | `stop cg_hub` | sess_a, sess_b | sess_stl, stl_a, stl_sess | same | control | **3 runs**: hub, sess_a, sess_b stopped; the rest kept running |
| E6d | mixed | `stop -s cg_hub` | sess_a, sess_b | — | same | control, sess_stl, stl_a, stl_sess | **3 runs**: all six stopped; control kept running. **Contradicts v1 and v2** |
| E7 | probe-default-state | `restart -s cg_processor` | alert | display | same | logger, sensor | optional, pending |
| E8 | baseline | `stop -s cg_processor` | alert | — | same | display, logger, sensor | optional, pending |

### 6.1 Actual results: E1 and E2

Environment: QNX 8.0.0 x86_64 (`vbox-qnx800-x86_64`, QNX Toolkit VirtualBox target), slm `TAGID=QNXOS_800-135`
(`DATE=2023/11/19`), Windows 11 host, configuration `baseline.xml` (`71e62054e80d`).

| | E1 `restart cg_logger` | E2 `restart -s cg_logger` |
|---|---|---|
| Runs | 3, all exit 0, all pre and post stable | 3, all exit 0, all pre and post stable |
| cg_logger | restarted 3/3 | restarted 3/3 |
| sensor, processor, alert, display | **kept running 3/3** (same PIDs) | **restarted 3/3** (new PIDs, SIGTERM in their own logs) |
| slmctl command time | median 20 ms (18–22) | median 31 ms (25–33) |
| Recovery (last READY) | median 16 ms (15–19) | median 455 ms (442–466) |
| Order (run 1) | logger STOP +9 ms, START/READY +15 ms | alert, display, logger STOP at +14 ms and processor STOP at +16 ms. Logger READY at +27 ms. Sensor STOP at +121 ms, then START at +126 ms. Processor START at +231 ms, alert at +335 ms, display at +440 ms |
| Model v1 | consistent | **discrepancies**: 4 unexpected per run |
| Model v2 | consistent (4 conditional, observed) | consistent (4 conditional, observed) |

In E1 the dependents noticed the logger restart at application level: `LOGGER_LOST`, then they reconnected.
That is what a stateless dependency leaves to the client.

### 6.2 Actual results: E3 to E6

Same target and slm build as E1/E2. Every condition has 3 runs, and every component behaved identically in all
3 runs of its condition (repeatable 3/3). Configurations: `updated.xml`, and `mixed.xml` (`de5bea6ebc89`).

| Id | Affected 3/3 (restarted or stopped) | Kept running 3/3 | v1 | v2 | slmctl command, median (min–max) | Recovery (last READY) |
|---|---|---|---|---|---|---|
| E3 | logger, alert, display | sensor, processor | consistent | consistent | 20 ms (18–21) | 441 ms (429–456) |
| E4 | logger, alert, display, sensor, processor | — | **discrepancies** | consistent | 20 ms (19–20) | 684 ms (665–710) |
| E5a | hub, sess_a, sess_b | sess_stl, stl_a, stl_sess, control | consistent | consistent | 21 ms (20–22) | 455 ms (449–456) |
| E5b | hub, sess_a, sess_b, sess_stl, stl_a, stl_sess | control | **discrepancies** | consistent | 23 ms (23–23) | 232 ms (229–242) |
| E6a | logger | sensor, processor, alert, display | consistent | consistent | 20 ms (19–21) | n/a (stop) |
| E6b | logger, sensor, processor, alert, display | — | **discrepancies** | **discrepancies** | 23 ms (20–27) | n/a |
| E6c | hub, sess_a, sess_b | sess_stl, stl_a, stl_sess, control | consistent | consistent | 19 ms (19–21) | n/a |
| E6d | hub, sess_a, sess_b, sess_stl, stl_a, stl_sess | control | **discrepancies** | **discrepancies** | 22 ms (20–43) | n/a |

Lifecycle order in run 1 (ms after the command):

- **E3:** display STOP +10, alert +113, logger +214. Then logger START +222, alert +322, display +440.
- **E4:** display STOP +12, alert +114, then logger, processor and sensor +218–219. Starts in dependency order:
  logger +222, sensor +336, processor +438, alert +548, display +663.
- **E5a:** sess_b STOP +11, sess_a +112, hub +215. Then hub START +218, sess_a +332, sess_b +453. sess_stl and
  stl_a logged `SERVER_LOST` and reconnected without being restarted.
- **E5b:** all six STOP between +9 and +16. Starts in three layers: hub +19; sess_a and stl_a +122–124; then
  sess_b, sess_stl and stl_sess +234–242.
- **E6a:** logger STOP +12 only. **E6b:** alert, display, logger +14, processor +16, sensor +118.
  **E6c:** sess_b +11, sess_a +113, hub +217. **E6d:** sess_b, sess_stl, stl_sess +10; sess_a +14; stl_a +15;
  hub +16. No START follows in any stop condition.

**Hypotheses** (for these configurations on this target):

| Hypothesis | Result |
|---|---|
| H1 session edges propagate | **Held** in every run |
| H2 no stateless propagation without `-s` | **Held** (E1, E3, E5a, E6a, E6c). This includes `cg_sess_stl`, which kept running although its prerequisite `cg_sess_a` was itself restarted |
| H3 `restart -s` stops stateless dependents | **Held** (E2, E4, E5b) |
| H4 the stateless edge is the boundary | **Held**: without `-s`, nothing behind a stateless edge was touched (`cg_stl_sess` kept running). With `-s`, propagation continued through the stateless edge and the session edge behind it (`cg_stl_sess` restarted) |
| H5 `stop -s` behaves like `restart -s` | **Held** (E6b, E6d). Model v2's `stop -s` prediction is therefore **refuted** for these configurations |
| H6 control untouched | **Held**: `cg_control` kept its PID in all 12 mixed runs |

### 6.3 Actual results: holdout E9a to E9d

Run on 2026-12-12 from 15:16 UTC with revision `5aba135`, which already contained v3 and its predictions for
`holdout.xml` (recorded 14:38 UTC). All 12 runs exited 0, were stable before and after, and the three repeats of
each condition agreed. Observed, per condition:

| Condition | Went down | Kept running | v1 | v2 | v3 |
|---|---|---|---|---|---|
| E9a `restart cg_rb_bus` | bus, motion, safety, planner, hmi | vision, gripper, telemetry | consistent | consistent | consistent |
| E9b `restart -s cg_rb_bus` | bus, motion, safety, planner, hmi, vision, gripper | telemetry | **discrepancies** | consistent | consistent |
| E9c `stop cg_rb_bus` | bus, motion, safety, planner, hmi | vision, gripper, telemetry | consistent | consistent | consistent |
| E9d `stop -s cg_rb_bus` | bus, motion, safety, planner, hmi, vision, gripper | telemetry | **discrepancies** | **discrepancies** | consistent |

Counted per component per run:

| Model | Firm predictions correct | Firm predictions wrong | Conditional (not counted as correct) |
|---|---|---|---|
| v1 (original) | 72 | 12 (E9b, E9d: vision, gripper) | 12 |
| v2 | 72 | 6 (E9d: vision, gripper) | 18 |
| **v3 (current, frozen)** | **72** | **0** | 24 |
| Rule R1 | 96 | 0 | — |

Restart recovery (median of 3, VM): 455 ms for E9a, 560 ms for E9b. These are VM timings, not real-time data.

**Reading.** H1, H3, H5 and H6 held on the holdout configuration as well. v3 passed the acceptance rule of
section 9: no holdout run contradicted it. It passed partly by not committing: vision and gripper were
*possible* in all four conditions. R1, which does commit, was right in all 96 component-runs. Planner (session to
motion, stateless to vision) and hmi (stateless to planner, session to safety) went down even without `-s`,
because each also had a session path to the target; this is consistent with R1, which looks for any followed path.

## 7. Comparison tables

`changeguard experiments matrix` and the **Experiment matrix** tab compute these from the bundles. Each pair
differs in one factor.

| Pair | Factor | Components whose behaviour differs |
|---|---|---|
| E1 vs E2 | `-s`, baseline | 4: sensor, processor, alert, display kept running → restarted |
| E3 vs E4 | `-s`, updated | 2: sensor, processor kept running → restarted |
| E5a vs E5b | `-s`, mixed | 3: sess_stl, stl_a, stl_sess kept running → restarted |
| E1 vs E3 | configuration, plain restart | 2: alert, display kept running → restarted (their edges became session) |
| E2 vs E4 | configuration, `restart -s` | 0: everything restarted in both |
| E1 vs E6a, E2 vs E6b, E5a vs E6c, E5b vs E6d | stop vs restart | 0 in each pair: stop affected exactly the components restart affected, and left them stopped |

E6a and E6b are compared with E1 and E2, which ran in earlier sessions (2026-12-11 and 2026-12-12). This
comparison therefore spans sessions (see section 10). To compare within one session, run
`qnx/scripts/run_experiments.sh E1 E2 E6`. New E1 and E2 runs get new ids and do not replace the originals.

## 8. Interpretation

Across three configurations, two operations and 30 runs on this target, one rule describes every observation:

- **Session edges** are always followed.
- **Without `-s`,** a stateless edge is not followed, even when the prerequisite is itself restarted as a
  dependent (`cg_sess_stl` in E5a). The client only sees a lost connection and reconnects.
- **With `-s`,** for `stop` and `restart` alike, a stateless edge is followed like a session edge, and propagation
  continues past it.
- **`stop`** affects the same components as the corresponding `restart`.

This fits the reading "`-s`: ignore the *stateless marking* and treat the edge like any other dependency". It is
the opposite of the reading model v1 was built on. The documentation states neither. The data shows what this slm
build did with these configurations. It does not establish what slm guarantees, and it is not a defect report.

**Per research question:**

- **RQ1** (plain restart): no. Stateless-only dependents kept running in E1, E3 and E5a.
- **RQ2** (`restart -s`): yes, in all three configurations (E2, E4, E5b).
- **RQ3** (changed structure): the E1/E2 pattern held on updated.xml. The only difference is that alert and
  display, whose edges became session, now restart under plain restart as well (E1 vs E3).
- **RQ4** (beyond the boundary): without `-s`, propagation stops at a stateless edge in both orders. With `-s`
  it continues in both orders (E5a, E5b).
- **RQ5** (stop): yes. `stop` and `stop -s` affected exactly the components `restart` and `restart -s` did.

**Timing:** without `-s`, session dependents were stopped one layer at a time, about 100 ms apart. With `-s` they
were all signalled within a few milliseconds. These are VM timings, recorded for observation only. They are not
performance or real-time figures.

## 9. Prediction-model limitations and refinement

- **Model v1** claimed certainty ("unaffected") for `-s` where the documentation does not settle it. E2 refuted
  it for one configuration.
- **Model v2** (current) marks `restart -s` stateless dependents as *possible* and cites E2. It deliberately
  leaves `stop -s` unchanged (H5 is not assumed).
- **Not modelled:** the order and timing of restarts, `SLM:repair` policies, and application-level reconnection.

**Decision rules, fixed before E3–E6 run.** A further model change will be proposed only after reviewing the
real results, and only as follows.

| Observation | Proposed change |
|---|---|
| H3 holds in E4 and E5b (3/3 each) | Keep `restart -s` stateless dependents *possible*, now citing 3 configurations. Do **not** make them *certain*: one target and one slm build are not enough. |
| H3 fails in E4 or E5b | Keep *possible*, and record that the behaviour depends on the configuration. Investigate before changing anything. |
| H5 holds in E6b and E6d | Proposed **model v3**: `stop -s` stateless dependents become *possible* (Q-STATELESS-STOP-S, observed). |
| H5 rejected (dependents keep running) | No change. Model v2's `stop -s` reading is confirmed for these configurations. |
| H1 or H6 fails | Treat it as a defect in the experiment or the model, not as a refinement. Stop and investigate. |
| Runs disagree within one condition | No change. Report the condition as inconclusive. |

**Outcome (decision rules applied after the results):**

- **H3 held** (E4, E5b). `restart -s` stateless dependents stay *possible*, now citing three configurations
  (E2, E4, E5b). They are not made *certain*.
- **H5 held** (E6b, E6d). This triggers the proposed **model v3**: `stop -s` stateless dependents become
  *possible* (Q-STATELESS-STOP-S, observed). v3 was approved and **implemented** on 2026-12-12 (now the current model).
  It must pass the holdout below.
- **H1 and H6 held**, so no defect was found in the experiment, and no condition had runs that disagreed.
- **H2** was not covered by a decision rule, so Q-STATELESS-NO-S stays *possible*. One target and one slm build
  are not enough to make "unaffected" certain.

Model v2 is **known to be wrong** for `stop -s` on these configurations. Under v3 the Experimental findings view
marks E6b and E6d as explained by v3 (v1 and v2 contradicted), and the matrix shows them as *resolved* under v3
and *unexpected* under v1 and v2.

**Holdout.** If E3–E6 lead to a model v3, v3 must be tested on a configuration that played no part in deriving
it. The proposal:

- **File:** `holdout.xml`, written *after* v3 and before running it.
- **Structure:** a diamond, where the target has both a session dependent and a stateless dependent, both of
  which are prerequisites of one shared component. Plus a three-edge chain alternating stateless, session,
  stateless, and one `depend` without a `state` attribute.
- **Procedure:** record its predictions with `changeguard experiments preregister` before the runs, then run
  restart, restart -s, stop and stop -s 3 times each.
- **Rule:** v3 is accepted only if holdout runs that were not used to derive it are consistent with it. The same
  evidence is never used both to refine the model and to validate it.

**What was actually built and run (2026-12-12).** `holdout.xml` is a robot cell with eight components. It keeps
the diamond (target `cg_rb_bus` with a session dependent `cg_rb_motion` and a stateless dependent `cg_rb_vision`,
both prerequisites of `cg_rb_planner`) and adds a second session branch (`cg_rb_safety`), a component with two
prerequisites of different kinds (`cg_rb_hmi`) and an independent control (`cg_rb_telemetry`). It departs from
the proposal above in two ways, recorded here rather than hidden: it has **no** `depend` without a `state`
attribute (that question belongs to E7, which has not been run, and gives no firm expectation), and its longest
chain is hmi -stateless-> planner -session-> motion -session-> bus, not the alternating three-edge chain.
**Outcome:** no holdout run contradicted v3 (section 6.3), so v3 is accepted for these configurations on this
target.

## 10. Threats to validity

- **One target:** a QNX Toolkit VirtualBox VM, with one slm build (`QNXOS_800-135`). Other builds, hardware,
  hypervisors or QNX releases may behave differently.
- **Synthetic services:** one small C program under several names. Real services, with other start-up times,
  `waitfor` conditions or repair policies, are not covered.
- **Repair policy:** every component has `SLM:repair restart`. Whether repair interacts with `slmctl stop` is not
  documented. If a stopped component reappears in E6, the post-phase samples and lifecycle logs show it.
- **Sampling:** state samples are 200 ms apart, and PIDs and lifecycle logs are compared before and after.
  A component that restarted twice would still show as *restarted*.
- **Repetitions:** runs within one session are close in time and are not independent samples. Three repetitions
  show repeatability on this target, not a guarantee.
- **Late recording:** E1 and E2 predictions were recorded after the runs. Model v1 dates from 2026-12-11,
  before E2; v2 was derived *from* E2, so E2 does not validate v2.
- **Timing:** command and recovery times come from a VM. They say nothing about real-time behaviour or
  production safety.

## 11. Reproduction

```sh
# Host with QNX SDP 8.0 (Linux or Windows Git Bash), target reachable over SSH as root
export CG_TARGET=root@<target-ip>
qnx/scripts/run_experiments.sh E3 E4 E5 E6        # E5 = E5a+E5b, E6 = E6a..E6d; 3 runs each
# Analysis host
changeguard evidence import-raw evidence/raw/<run-id> -o evidence/<run-id>.json
changeguard evidence validate evidence/<run-id>.json            # current model
changeguard evidence validate evidence/<run-id>.json --model 1  # original model
changeguard experiments matrix                                  # all conditions, comparisons
```

Step-by-step Windows instructions are in [EXPERIMENTS.md](EXPERIMENTS.md#running-e3e6-on-the-windows-host).
The raw output of every run stays in `evidence/raw/<run-id>/`, unchanged.

## 12. References

- QNX SDP 8.0 `slm` utility reference: <https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slm.html>
- QNX SDP 8.0 `slmctl` utility reference: <https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slmctl.html>
- QNX SDP 8.0 C Library Reference: `name_attach()`, `name_open()`, `MsgSend()`, `MsgReceive()`, used by the demonstration services
- ChangeGuard: [EXPERIMENTS.md](EXPERIMENTS.md) (procedure and evidence format), [CODELAB.md](CODELAB.md) Part 6 (exercise)
