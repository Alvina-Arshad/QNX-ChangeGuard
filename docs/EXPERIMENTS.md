# Runtime experiments

> **Status: designed and implemented, not yet executed.** No result in this repository comes from a
> QNX target yet. The scripts were checked with `sh -n` / `bash -n`, and the C sources with
> `clang -fsyntax-only -Wall -Wextra -Wpedantic` against hand-written stubs of the documented QNX
> signatures on macOS (clean). They have not been compiled with `qcc` or run
> on QNX 8.0. Expect to fix small issues on the first run. Record them in PROJECT_STATUS.md.

## Purpose

The SDP 8.0 `slm` and `slmctl` reference pages leave two restart behaviours open (see
[ARCHITECTURE.md](ARCHITECTURE.md#prediction-model)). ChangeGuard predicts both readings and
settles each question by observation, for a specific configuration on a specific target.

| Question | Documentation says | Gap |
|---|---|---|
| **Q-STATELESS-NO-S** | stateless dependents are unaffected; `-s` ignores stateless dependencies when stopping | Why does `-s` exist, if stateless dependents are already unaffected without it? |
| **Q-DEFAULT-STATE** | `state="session|stateless"` | No default is given for an omitted `state` attribute |
| **Q-STOP-WORDING** | `slmctl`: "When you stop a component, SLM first stops any dependencies"; the `depend` and `restart` descriptions talk about *dependents* | Is "dependencies" meant literally? Do prerequisites keep running? (expected: yes) |
| **Q-ISOLATED-INSTANCE** | `slm -n path` sets the control path | Can a second slm instance run beside the system one? |
| **Q-EXIT-CODES** | not documented | What do `slmctl` operations return? |

## Demonstration subsystem

These are five synthetic medical-equipment services, all built from [`qnx/services/cg_node.c`](../qnx/services/cg_node.c):

| Component | Role | Baseline dependencies | Updated dependencies |
|---|---|---|---|
| `cg_logger` | event log server | — | — |
| `cg_sensor` | samples a synthetic signal | logger (stateless) | logger (stateless), `-r 20`, priority 22f |
| `cg_processor` | filters sensor values | sensor (session), logger (stateless) | same, `repair backoff=2` |
| `cg_alert` | raises alarms on thresholds | processor (session), logger (stateless) | processor (session), **logger (session)** |
| `cg_display` | renders state | processor (stateless), alert (stateless) | processor (stateless), **alert (session)** |

Each service:
- registers `/dev/name/local/<name>` with `name_attach()`; slm's `waitfor wait="pathname"` uses this as the readiness signal
- connects to its server with `name_open()` and talks to it with `MsgSend()`
- handles `_PULSE_CODE_DISCONNECT` and reconnects on loss
- appends lifecycle lines (`realtime_ms  mono_ms  pid  ppid  EVENT  detail`) to `<run>/<name>.events`

The lifecycle log gives each observation a second source that is independent of slm.

## Experiment plan ([`qnx/experiments/plan.tsv`](../qnx/experiments/plan.tsv))

Each experiment runs three times. The predictions below are ChangeGuard's static output (`changeguard impact … --format json`).

| Id | Config | Command | Certain | Possible (question) | Purpose |
|---|---|---|---|---|---|
| E1 | baseline | `restart cg_logger` | — | sensor, processor, alert, display (Q-STATELESS-NO-S) | **Settles Q-STATELESS-NO-S.** The logger has only stateless dependents |
| E2 | baseline | `restart -s cg_logger` | — | — | Control for E1. All four are predicted unaffected |
| E3 | updated | `restart -s cg_logger` | alert, display | — | Effect of the change: alert → logger is now a session dependency |
| E4 | baseline | `restart -s cg_sensor` | processor, alert | — | A session chain; display (stateless) predicted unaffected |
| E5 | probe | `restart -s cg_processor` | alert | display (Q-DEFAULT-STATE) | **Settles Q-DEFAULT-STATE.** display → processor has no `state` |
| E6 | updated | `restart cg_logger` | alert, display | sensor, processor (Q-STATELESS-NO-S) | Session and stateless edges together |
| E7 | baseline | `stop -s cg_processor` | alert | — | Q-STOP-WORDING: prerequisite `cg_sensor` should keep running |

Comparing E1 with E2 is the key result. If the stateless dependents' PIDs change in E1 but not
in E2, then plain `restart` does stop stateless dependents on this target, and `-s` is what keeps
them running. Any other outcome is recorded as observed. ChangeGuard reports the outcome and does
not extend it beyond the tested configuration.

## Results so far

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
rates every E2 run *DISCREPANCIES*: 1 confirmed, 4 *unexpected* (predicted unaffected, observed restarted).
Taken together, E1 and E2 show the opposite of the model's reading of `-s` for this configuration on this target:
without `-s` the stateless dependents were left running; with `-s` they were restarted. The static model has
**not** been changed; the discrepancy is shown as found.

## Procedure (`qnx/scripts/cg_experiment.sh`, one run)

1. **Allowlist:**
   - the operation must be `restart` or `stop`
   - the target must be a `cg_*` component
   - the configuration must be a bare `.xml` name in `$CG_BASE/configs`
   - the experiment id may contain only `[A-Za-z0-9._-]`
   - the script must run as root (slmctl requires UID 0)
2. **Isolation:**
   - the script refuses to run if `/dev/slm-changeguard` exists
   - it starts `slm -n /dev/slm-changeguard -V <config>` in the background
   - it never uses `/dev/slm`
3. **Identification:**
   - experiment id, configuration name and `cksum`, a copy of the configuration
   - `uname -a`, hostname
   - the slm and slmctl paths, `use -i slm`
   - sampling parameters
4. **Pre-operation stability:** samples `slmctl "active -v"` every 200 ms until 5 consecutive samples
   are identical and the number of `ACTIVE` entries is at least the number of `listall` entries.
   Times out after 30 s; a timeout is recorded and the run stops.
5. **Pre snapshot:**
   - `active`, `listall`, `inactive`, `dead`, `waiting`, `starting`, `stopping` (all with `-v`)
   - `pidin arg`
6. **One operation:** `slmctl -n /dev/slm-changeguard "<op> [-s] <target>"`, recording the start and
   end times, exit code, stdout and stderr.
7. **Post-operation stability:**
   - after `restart`: the same criterion as step 4
   - after `stop`: identical output only, because stopped components stay inactive
8. **Post snapshot:** as in step 5.
9. **Cleanup (always, through `trap`):**
   - SIGTERM to the isolated slm, then SIGKILL after 5 s. slm's `-x` default terminates its components.
   - SIGTERM to any demo process that outlived slm, identified only by PIDs that the services
     logged themselves and whose command line is under `$CG_BASE/bin/cg_`
   - copies the lifecycle logs
   - records whether the control path still exists
   - writes `DONE` with the exit status

`qnx/scripts/cg_cleanup.sh` removes a stale instance left by an interrupted run.

## Evidence format

The target writes `results/<id>/raw.tsv`. Each line is a tab-separated record of one of these kinds:
`META`, `PHASE`, `SAMPLE`, `CMD`, `ERROR`. Alongside it are `*.out`/`*.err`, `config.xml`,
`events/*.events` and `DONE`.

`changeguard evidence import-raw` converts this into a `changeguard.evidence/v1` JSON bundle containing:
- the verbatim configuration and its SHA-256
- the environment, phases, samples, commands and service events
- the SHA-256 of every raw file
- import warnings, and a fingerprint

The UI and `changeguard evidence validate` check the configuration hash before comparing.

## Interpreting results

- A component counts as **restarted** only if its PID changed (slm view) and it logged
  `STOP` then `START` in the operation window (service view).
- If the two views disagree, the result is **inconclusive**. It is shown as inconclusive and never
  resolved in favour of the prediction.
- If the subsystem did not stabilise, the whole run is **inconclusive**.
- Three repetitions per experiment expose flaky behaviour. The UI lists each run separately.
- A result applies to the tested configuration, target image and SDP build. It is not a statement
  about QNX in general, and it does not establish production safety or real-time behaviour.
