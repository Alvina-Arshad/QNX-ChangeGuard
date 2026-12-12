# QNX technology evidence

This page lists where the QNX-specific work in ChangeGuard can be verified in the repository. Everything
listed under "Runtime" was produced on a real QNX 8.0 target; nothing in it was generated or edited.

## 1. Native QNX services (C, built with the SDP 8.0 toolchain)

| What | Where |
|---|---|
| One C program, `cg_node.c`, built as 20 named demonstration services (5 medical, 7 mixed-chain, 8 robot-cell), plus the `cg_ts` timestamp helper | [`qnx/services/`](../qnx/services) |
| Build with `qcc -Vgcc_ntox86_64` (SDP 8.0) | [`qnx/services/Makefile`](../qnx/services/Makefile) |
| QNX message passing: `name_attach`, `name_open`, `MsgSend`, `MsgReceive`, `MsgReply` | `qnx/services/*.c` |
| Lifecycle events (`START`, `READY`, `SIGTERM`, `LOGGER_LOST`, …) with timestamps, written by each service | `qnx/services/*.c`, events in `evidence/raw/*/events/` |

## 2. SLM configurations and an isolated SLM subsystem

| What | Where |
|---|---|
| Original SLM configurations: baseline, updated, mixed session/stateless chain, holdout robot cell, default-state probe | [`qnx/configs/`](../qnx/configs) |
| Isolated `slm -n /dev/slm-changeguard` instance; the script refuses to run if that path exists | [`qnx/scripts/cg_experiment.sh`](../qnx/scripts/cg_experiment.sh) |
| Allowlist: only `restart` or `stop` (optionally `-s`) on named `cg_*` components, never free text | same file, the `case` allowlist |
| Host driver: build, deploy over SSH, run plan ids, pull results | [`qnx/scripts/run_experiments.sh`](../qnx/scripts/run_experiments.sh) |
| Cleanup that stops only the demonstration instance | [`qnx/scripts/cg_cleanup.sh`](../qnx/scripts/cg_cleanup.sh) |

## 3. Documented SLM semantics in the analysis engine

| What | Where |
|---|---|
| Parser for `SLM:system`, `SLM:component`, `SLM:module`, `command`, `args`, `depend state=`, `priority`, `repair`, `stop`, `waitfor`, … (prefixed and unprefixed) | [`backend/changeguard/slm/`](../backend/changeguard/slm) |
| Secure XML: expat + defusedxml protections; `<!ENTITY … SYSTEM>` reported as unsupported, never expanded | `backend/changeguard/slm/safe_xml.py` |
| Restart/stop propagation from the documented `slmctl` order, session vs stateless, `-s`, with certain/possible bounds | [`backend/changeguard/impact.py`](../backend/changeguard/impact.py) |
| Open documentation questions, each linked to the experiment that addresses it | [`backend/changeguard/uncertainty.py`](../backend/changeguard/uncertainty.py) |

## 4. Runtime evidence from a QNX 8.0 target

| What | Value |
|---|---|
| Target | QNX Toolkit VirtualBox image, `uname`: `QNX vbox-qnx800-x86_64 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64` |
| `slm` build (from `use -i`) | `DESCRIPTION=QNX System Launch and Monitor`, `TAGID=QNXOS_800-135`, package `com.qnx.qnx800.target.base.slm/0.0.1.00135T202311191043L` |
| Host | Windows x86_64 with QNX SDP 8.0: `qcc -Vgcc_ntox86_64`, GNU Make, Git Bash, OpenSSH; QNX Toolkit for VS Code to run the VM |
| Kernel build | `8.0.0 2026/10/30-09:10:05EDT` (from `uname -a` on the target, recorded in every bundle) |
| Runs | 42: 30 development runs (E1–E6d, 2026-12-11/12) and 12 holdout runs (E9a–E9d, 2026-12-12) on four configurations |
| Raw target output (unaltered) | [`evidence/raw/`](../evidence/raw): `raw.tsv` (samples, commands, exit codes, timings), per-service `events/`, `slm`, `slmctl` and `use -i` output |
| Imported bundles (JSON, with SHA-256 of the configuration and the raw files) | [`evidence/*.json`](../evidence) |
| Predictions recorded before each run (append-only) | [`qnx/experiments/predictions.json`](../qnx/experiments/predictions.json) |
| Plan | [`qnx/experiments/plan.tsv`](../qnx/experiments/plan.tsv) |

To check a bundle yourself: `changeguard evidence validate evidence/E2-r1-20261212T121025Z.json --model 1`
reproduces the original discrepancy, and `--model 3` shows the current model's result.

## 5. What was found

- **E2** (`restart -s cg_logger`, baseline, ×3): all four stateless dependents restarted. Model v1 had
  predicted they would keep running. This led to model v2.
- **E6b, E6d** (`stop -s`, two configurations, ×3 each): stateless dependents stopped. v2 had predicted they
  would keep running. This led to model v3.
- **All other conditions** (E1, E3, E4, E5a, E5b, E6a, E6c): consistent with v2 and v3.
- **Holdout E9a–E9d** (`holdout.xml`, predictions frozen before the runs, 3 runs per condition): consistent
  with v3 in all 12 runs (72 firm predictions correct, 0 wrong, 24 conditional). v2 would have been wrong for
  `stop -s` (E9d) and v1 for both `-s` conditions.

These are differences from ChangeGuard's reading of the documentation, observed on one target and one `slm`
build. They are not presented as QNX defects, and they make no claim about production safety or real-time
behaviour. Full report: [`docs/EXPERIMENTAL_FINDINGS.md`](../docs/EXPERIMENTAL_FINDINGS.md).

## 6. What is not in the repository

No QNX SDP files, no `slm` or `slmctl` binaries, no licence keys, no target images, no credentials. The
target-side binaries come from the user's own SDP installation at run time.
