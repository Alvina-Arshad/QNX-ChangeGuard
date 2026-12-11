# Codelab: Predict, then prove: SLM restart behaviour on QNX 8.0

**Duration:** about 30 minutes for Parts 1–3 (host only), plus about 45 minutes for Part 4 (needs a QNX 8.0 target).
**You will learn:**

- how QNX SLM's `session` and `stateless` dependencies decide what a restart takes down
- how to review a configuration change for restart impact before deploying it
- how to write a native QNX service that SLM can wait for, using `name_attach()`
- how to check a prediction on a real target without touching the system's own SLM instance

> **Status of this codelab:** Parts 1–3 were run while writing it; the outputs shown are real.
> Part 4 uses scripts that are implemented but have **not yet been run on a QNX 8.0 target**.
> Its outputs are therefore described, not shown.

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

With `-s`, all four other services are predicted unaffected, because every edge into
`cg_logger` is stateless. Now drop `-s`:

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

## Next steps

- Run the full plan (`qnx/scripts/run_experiments.sh` with no arguments) to also settle Q-DEFAULT-STATE (E5)
  and check the stop semantics (E7).
- Add your own configuration pair to `examples/scenarios/` with a `scenario.json` describing the
  expected diagnostics and impact. It becomes a regression test and a scenario card in Tests & reports.
