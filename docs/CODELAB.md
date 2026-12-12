# Codelab: Predict, then prove: SLM restart behaviour on QNX 8.0

**Duration:** about 30 minutes for Parts 1–3 (host only), about 45 minutes for Part 4 (needs a QNX 8.0 target), about 20 minutes for Part 5 (host only, uses committed real evidence), and about 30 minutes for Part 6 (designing and running a controlled experiment programme; running it needs the target).
**You will learn:**

- how QNX SLM's `session` and `stateless` dependencies decide what a restart takes down
- how to review a configuration change for restart impact before deploying it
- how to write a native QNX service that SLM can wait for, using `name_attach()`
- how to check a prediction on a real target without touching the system's own SLM instance
- how to spot a discrepancy between prediction and evidence, and refine a model without over-generalising
- how to design controlled follow-up experiments: one factor at a time, predictions recorded first, every run kept

> **Status of this codelab:** Parts 1–3 and 5 were run while writing it; the outputs shown are real.
> Part 4 was executed for E1 and E2 on a QNX 8.0 VirtualBox target created with the QNX Toolkit (Windows host);
> the evidence is in `evidence/`. Part 6's experiments (E3–E6d) were run 3 times each on the same target, after their
> predictions had been recorded; section 6.6 shows the actual results.

## Part 0: Setup (host)

```sh
git clone <this repository> && cd QNX-ChangeGuard
python3.11 -m venv .venv && source .venv/bin/activate
pip install -e "backend[server,dev]"
```

## Part 1: Read an SLM configuration the way slm does

Open [`qnx/configs/baseline.xml`](../qnx/configs/baseline.xml). A component looks like this:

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

The `slm` reference for SDP 8.0 documents the two dependency states:

- `state="session"`: if `cg_processor` must be stopped or restarted, SLM **first stops** `cg_alert`.
- `state="stateless"`: `cg_logger` must be running before `cg_alert` starts, but restarting the logger
  leaves `cg_alert` **unaffected**.

`slmctl "restart c"` stops the component's dependents, stops it, starts it, and then starts the
dependents that can be started. `slmctl "restart -s c"` "ignores any stateless dependencies when stopping".

Check the file:

```sh
changeguard check qnx/configs/baseline.xml
```

The parser accepts the undeclared `SLM:` prefix. It reports missing components, cycles and
`depend` elements without `state`, and it refuses entity tricks:

```sh
changeguard check examples/scenarios/06-external-entity/updated.xml      # exit 1, XML_ENTITY_FORBIDDEN
```

## Part 2: Predict the blast radius of a restart

```sh
changeguard impact qnx/configs/baseline.xml cg_logger -s
```

With `-s`, the current model (v2) lists all four other services as **possible**, tagged
`Q-STATELESS-WITH-S`. That was not always the case: the original model (v1) predicted them unaffected,
and a real QNX run proved it wrong. Part 5 walks through that discovery. To see the original reading:

```sh
changeguard impact qnx/configs/baseline.xml cg_logger -s --model 1     # all four: unaffected
```

Now drop `-s`:

```sh
changeguard impact qnx/configs/baseline.xml cg_logger
```

All four are now listed as **possible**, tagged `Q-STATELESS-NO-S`. This is the documentation
gap: if stateless dependents were always unaffected, `-s` would have nothing to do. ChangeGuard
does not choose between the two readings. It reports which outcome depends on the open question.

## Part 3: Review a change like a CI gate would

The updated configuration changes two dependencies from stateless to session, among other edits:

```sh
changeguard review qnx/configs/baseline.xml qnx/configs/updated.xml
echo "exit=$?"            # exit=1: the impact-increase gate failed
```

The review reports `cg_logger: certain 0 → 2, possible 4 → 2`. Restarting the logger now certainly
takes down `cg_alert` and `cg_display`, i.e. the alarm path. To see it visually:

```sh
cd frontend && npm ci && npm run build && cd .. && changeguard serve
```

1. Open http://127.0.0.1:8000 and click **Load demonstration pair** (or **Start guided demo** on the welcome screen).
2. Open **Service architecture**, select `cg_logger`, and click *Simulate restart*.
   The pink path explains each affected component.
3. Open **Impact simulator** and change `cg_alert → cg_logger` back to stateless. The blast radius
   returns to the baseline value; the stored file is unchanged.
4. Open **Tests & reports → Quality gates & CI**, turn `impact-increase` off and watch the gate pass. Then download the report.
5. A smaller blast radius is not automatically safer. Open the medical industry example (configuration-pair
   dialog → **Industry examples** → *Medical: infusion pump*). The default gates pass, but the Overview turns
   amber: the advisory `ordering-weakened` check reports that the pump controller no longer waits for the
   dose-limit service. Make that check blocking in CI:

   ```sh
   D=examples/scenarios/09-medical-infusion-interlock
   changeguard review $D/baseline.xml $D/updated.xml                                         # exit 0
   changeguard review $D/baseline.xml $D/updated.xml --fail-on invalid,impact-increase,ordering-weakened   # exit 1
   ```

To enforce the same gate on pull requests, use [`examples/github-action/slm-review.yml`](../examples/github-action/slm-review.yml).

## Part 4: Prove it on a QNX 8.0 target

Prerequisites (see [QNX_SETUP.md](QNX_SETUP.md)):
- an x86_64 Linux or Windows host with QNX SDP 8.0
- a QNX 8.0 virtual target (`mkqnximage` QEMU image, or a Toolkit VMware/VirtualBox target)
- root SSH access to the target

### 4.1 Look at a service SLM can wait for

[`qnx/services/cg_node.c`](../qnx/services/cg_node.c) uses the QNX naming and message-passing APIs:

```c
name_attach_t *attach = name_attach(NULL, g_name, 0);   /* creates /dev/name/local/<name> */
...
rcvid_t rcvid = MsgReceive(attach->chid, &msg, sizeof msg, NULL);
...                                                      /* rcvid == 0: a pulse */
if (msg.pulse.code == _PULSE_CODE_DISCONNECT) ConnectDetach(msg.pulse.scoid);
...
coid = name_open(g_server, 0);                       /* client side */
MsgSend(coid, &req, sizeof req, &rep, sizeof rep);
```

Because the name only appears once the service is ready, `waitfor wait="pathname"` on
`/dev/name/local/<name>` is a true readiness signal for SLM. Each service also writes its own
lifecycle log (`START`, `READY`, `STOP signal=15`, …). That gives the experiment a second source
that does not depend on SLM.

### 4.2 Build with the QNX toolchain

```sh
source ~/qnx800/qnxsdp-env.sh
make -C qnx/services                    # x86_64; PLATFORM=aarch64le for arm64 targets
```

This produces `qnx/services/build/x86_64/{cg_logger,cg_sensor,cg_processor,cg_alert,cg_display,cg_ts}`.

### 4.3 Run the decisive pair of experiments

```sh
export CG_TARGET=root@$(mkqnximage --getip)   # or the address of your VM
qnx/scripts/run_experiments.sh E1 E2
```

For each run, the target script does the following:

1. starts its **own** `slm -n /dev/slm-changeguard` with the configuration
2. waits until `slmctl "active -v"` is unchanged for 5 samples
3. snapshots state and PIDs
4. performs exactly one `slmctl restart [-s] cg_logger`
5. waits until stable again and snapshots again
6. shuts its slm instance down

It never touches `/dev/slm` and refuses any operation other than `restart` or `stop` on a `cg_*` component.
The bundles land in `evidence/*.json`.

### 4.4 Compare prediction and observation

```sh
changeguard evidence validate evidence/E1-r1-<timestamp>.json
```

Or import the bundles in **Runtime validation**. For each component you get:
- the predicted outcome and the PIDs before and after
- what the service logged, and a verdict: `confirmed`, `unexpected`, `missed`,
  `resolved_affected`/`resolved_unaffected` for the *possible* predictions, or `inconclusive`
  if the two sources disagree

The **Uncertainty explorer** (Runtime validation) then moves Q-STATELESS-NO-S from *unresolved* to *observed*,
listing the experiments and the configuration hash it was observed on.

### 4.5 What you can, and cannot, conclude

- You learn how this SLM build behaved for this configuration on this target. That is evidence, not
  a specification. Re-run the plan when the SDP version, the image or the configuration changes.
- A consistent run does not establish production safety or real-time behaviour.
- If both sources disagree, treat it as a finding worth investigating, not as noise.

## Part 5: Exercise: when the evidence disagrees with the model

This part uses the real evidence committed in [`evidence/`](../evidence/). You do not need a QNX target for it.
It follows one discovery from start to finish: understand the documentation, predict, run a controlled
experiment, spot the discrepancy, refine the model.

### 5.1 Read the documented semantics

The `slmctl` reference says: `-s` = "ignore any stateless dependencies when stopping components".
The `slm` reference says a `stateless` dependent is unaffected when its prerequisite stops or restarts.

**Question for you:** what should `slmctl "restart -s cg_logger"` do to `cg_sensor`, which depends on
the logger through a `stateless` edge? Write your answer down before continuing.

### 5.2 Formulate the prediction

ChangeGuard's first model (v1) read the wording as "leave stateless dependents alone":

```sh
changeguard impact qnx/configs/baseline.xml cg_logger -s --model 1
```

Prediction: only `cg_logger` restarts; `cg_sensor`, `cg_processor`, `cg_alert` and `cg_display` keep running.
A prediction is only useful if it can be wrong, so note what would falsify it: a new PID for any of the four.

### 5.3 Run a controlled experiment

The experiment (E2) and its control (E1, the same restart without `-s`) were run three times each on a
QNX 8.0 VirtualBox target (Part 4 shows how). The control matters: it shows that the setup can observe
"kept running" when that is what happens.

```sh
changeguard evidence validate evidence/E1-r1-20261211T225501Z.json --model 1   # consistent
```

### 5.4 Identify the discrepancy

```sh
changeguard evidence validate evidence/E2-r1-20261212T121025Z.json --model 1
```

```text
RUNTIME experiment E2-r1-20261212T121025Z: slmctl "restart -s cg_logger": DISCREPANCIES (prediction model v1)
  config sha256=71e62054e80d stability={'pre': 'stable', 'post': 'stable'}

  unexpected           cg_alert       predicted=unaffected observed=restarted
                        slmctl: PID 13226015 before, 14729247 after.
                        lifecycle: STOP (signal=15) then START with PID 14729247.
  …
```

Two independent sources agree: slm's own `active -v` output shows new PIDs, and each service logged
`STOP signal=15` followed by a new `START`. All three runs show the same thing. Before blaming the model,
rule out the experiment: same configuration (sha256 `71e62054e80d…` on host and target), exact command
(`slmctl -n /dev/slm-changeguard restart -s cg_logger`, exit 0), stable before and after.

### 5.5 Refine the model, carefully

Three tempting conclusions are wrong here:

1. "QNX has a bug." The wording of `-s` also fits "ignore the *stateless* marking". This is a discrepancy
   with *our reading*, not a demonstrated defect.
2. "`-s` always restarts stateless dependents." One configuration on one target does not make a rule.
3. "So `stop -s` does too." Nothing was observed about `stop -s`.

Model v2 therefore changes only what the evidence supports: for `restart -s`, stateless dependents become
**possible** with a condition that cites E2. `stop -s` keeps the v1 reading and is flagged for its own experiments (E6b, E6d).

```sh
changeguard impact qnx/configs/baseline.xml cg_logger -s                          # v2: possible, Q-STATELESS-WITH-S
changeguard impact qnx/configs/baseline.xml cg_logger -s --operation stop         # unchanged, flagged Q-STATELESS-STOP-S
changeguard evidence validate evidence/E2-r1-20261212T121025Z.json               # v2: consistent, resolved: affected
```

The original model stays available (`--model 1`), so the discrepancy remains reproducible.
In the UI, open **Runtime validation → Experimental findings** to see the original prediction, the
observations, the revised prediction and the limitations side by side.

### 5.6 Your turn

Part 6 turns this into a complete, controlled investigation.

## Part 6: Design a controlled experiment programme

A single surprising run proves little. This part shows how ChangeGuard structures follow-up experiments so that
their results can be trusted: one factor at a time, predictions written down first, every run kept.

### 6.1 Vary one factor at a time

Every pair of conditions in [`qnx/experiments/plan.tsv`](../qnx/experiments/plan.tsv) differs in exactly one
factor:

| Factor | Pairs |
|---|---|
| Configuration | E1 vs E3, E2 vs E4 (baseline vs updated) |
| The `-s` flag | E1 vs E2, E3 vs E4, E5a vs E5b |
| Stop vs restart | E1 vs E6a, E2 vs E6b, E5a vs E6c, E5b vs E6d |

[`qnx/configs/mixed.xml`](../qnx/configs/mixed.xml) is designed to answer one question: does propagation cross a
stateless boundary? It puts each kind of chain behind the same target `cg_hub`. It also adds `cg_control`, which
depends on nothing: if it ever changes PID, the experiment itself is disturbing the system.

```sh
changeguard check qnx/configs/mixed.xml
changeguard impact qnx/configs/mixed.xml cg_hub            # sess_a, sess_b certain; the stateless chains possible
changeguard impact qnx/configs/mixed.xml cg_hub -s --model 1   # v1: the stateless chains unaffected
```

### 6.2 Write the predictions down before running

```sh
changeguard experiments preregister     # adds entries only for conditions that have none; never rewrites one
changeguard experiments matrix          # every condition: recorded prediction, observations so far
```

[`qnx/experiments/predictions.json`](../qnx/experiments/predictions.json) holds every model version's
prediction for every condition, with a timestamp and the configuration's sha256. If the configuration changes
afterwards, the matrix shows `config changed`. Conditions that already had runs when they were recorded are
marked `recorded_after_runs`, as E1 and E2 are here.

Also write down, before running, what you will conclude from each possible outcome. See the decision rules in
[EXPERIMENTAL_FINDINGS.md](EXPERIMENTAL_FINDINGS.md#9-prediction-model-limitations-and-refinement). For example:
if `stop -s` leaves the stateless dependents running, model v2 is confirmed and nothing changes; if it stops them,
a v3 is proposed, and v3 must then pass a holdout configuration that played no part in deriving it.

### 6.3 Run the conditions

```sh
export CG_TARGET=root@<target-ip>
qnx/scripts/run_experiments.sh E3 E4    # updated configuration
qnx/scripts/run_experiments.sh E5       # E5a and E5b
qnx/scripts/run_experiments.sh E6       # E6a to E6d
```

Each run starts a fresh isolated slm, waits for a stable state, issues one command and waits for a stable state
again. The summary at the end lists every run's exit status. A failed run is evidence too, so do not delete it.

### 6.4 Read the matrix

Import the bundles, then open **Runtime validation → Experiment matrix**:

- **Cells:** what QNX did across the runs (e.g. *restarted 3/3*), coloured by how it compares with the recorded
  prediction: confirmed, conditional observed, unexpected, inconclusive or not run.
- **v1/v2 switch:** recolours the same observations against the original model.
- **Pairwise comparisons:** list only the components whose behaviour changed between the two conditions.
- **Condition detail:** shows the observed propagation over the real dependency graph, the event timeline of
  one run (milliseconds after the command), repeatability, recovery time and the per-run verdicts.

### 6.5 Refine, or not

Change the model only when the evidence demands it, change only what it covers, and keep the old version
callable. Then test the new version on configurations it was not derived from. A refinement that is validated on
its own training evidence has not been validated.

### 6.6 What actually happened (one target, 30 runs)

| Condition | Affected 3/3 | Kept running 3/3 | v2 verdict |
|---|---|---|---|
| E3 updated, restart | logger, alert, display | sensor, processor | consistent |
| E4 updated, restart -s | all five | — | consistent |
| E5a mixed, restart | hub, sess_a, sess_b | sess_stl, stl_a, stl_sess, control | consistent |
| E5b mixed, restart -s | all except control | control | consistent |
| E6a / E6c, stop | same components as E1 / E5a | same as E1 / E5a | consistent |
| E6b / E6d, stop -s | same components as E2 / E5b | same as E2 / E5b | **discrepancies** |

Three lessons:

- **The model held where it had evidence.** Model v2 was revised after E2 for `restart -s` only, and it predicted
  E4 and E5b correctly on configurations it had never seen.
- **The model failed where it had chosen not to extrapolate.** v2 left `stop -s` unchanged on purpose, and
  E6b/E6d showed `stop -s` behaving like `restart -s`. Holding back was still right: the change is now backed
  by its own evidence, not by an assumption.
- **The decision rules decide, not the result.** Because the rules were written before the runs, the
  outcome proposes a v3 for `stop -s`. That v3 must then pass a holdout configuration before it is accepted.

Try it: open **Runtime validation → Experiment matrix**, switch between v1 and v2, and open E6b.

## Next steps

- Run the optional conditions E7 (Q-DEFAULT-STATE) and E8 (Q-STOP-WORDING).
- Add your own configuration pair to `examples/scenarios/` with a `scenario.json` describing the
  expected diagnostics and impact. It becomes a regression test and a scenario card in Tests & reports.
