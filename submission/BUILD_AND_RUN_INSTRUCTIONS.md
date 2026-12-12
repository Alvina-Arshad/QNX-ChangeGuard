# Build and run instructions

ChangeGuard has two parts. Judges only need **Part A**.

| | Part A: host tool | Part B: reproduce the QNX experiments |
|---|---|---|
| Needs | Python ≥ 3.11, Node.js ≥ 22.12, Git. macOS, Linux or Windows | An x86_64 Linux or Windows host with QNX SDP 8.0 (free non-commercial licence) and a QNX 8.0 target reachable over SSH |
| Does not need | QNX, a QNX account, an API key or any paid service | — |
| You get | The dashboard, CLI and GitHub Action, plus all 42 recorded QNX runs to inspect | New evidence bundles from your own target |

## Part A: host tool (about 5 minutes)

### One command (macOS, Linux, or Git Bash on Windows)

```sh
git clone https://github.com/Alvina-Arshad/QNX-ChangeGuard.git
cd QNX-ChangeGuard
sh scripts/verify_env.sh        # read-only check of the prerequisites
sh scripts/setup.sh             # venv, backend install, dashboard build, both test suites, CLI smoke check
.venv/bin/changeguard serve     # API + dashboard on http://127.0.0.1:8000 (local only)
```

`setup.sh` ends with `Done. Start ChangeGuard with: .venv/bin/changeguard serve`. Everything is installed inside
the project folder.

### By hand

```sh
python3 -m venv .venv && source .venv/bin/activate     # Windows (PowerShell): py -3.11 -m venv .venv; .venv\Scripts\activate
pip install -e "backend[server,dev]"
cd frontend && npm ci && npm run build && cd ..
changeguard serve
```

### What to try

1. Open http://127.0.0.1:8000 and click **Start guided demo**. Seven steps walk through the demonstration
   configuration pair.
2. Inspect the real QNX evidence: **Runtime validation → Import evidence bundle**, select all files in
   `evidence/*.json` (42 runs), then open **Experiment matrix** and **Experimental findings**.
   Or from the command line:
   ```sh
   source .venv/bin/activate
   changeguard evidence validate evidence/E2-r1-20261212T121025Z.json --model 1   # the original discrepancy
   changeguard evidence validate evidence/E2-r1-20261212T121025Z.json             # current model v3
   changeguard experiments matrix                                                 # all 16 planned conditions
   ```
3. Review a change like CI would:
   ```sh
   changeguard review qnx/configs/baseline.xml qnx/configs/updated.xml     # exit 1: restart impact increased
   changeguard impact qnx/configs/holdout.xml cg_rb_bus --operation stop -s
   ```
4. OpenAPI documentation: http://127.0.0.1:8000/api/docs

### Tests

```sh
cd backend && ../.venv/bin/pytest -q      # 163 passed
cd frontend && npm test                    # 34 passed
cd frontend && npm run build               # type check + production build
```

## Part B: reproduce the QNX experiments

Full guide: [docs/QNX_SETUP.md](../docs/QNX_SETUP.md); tutorial: Part 6 of the
[codelab](https://alvina-arshad.github.io/QNX-ChangeGuard/).

1. Install QNX SDP 8.0 with the QNX Software Center (myQNX account, free non-commercial licence) on an x86_64
   Linux or Windows host. Create a QNX 8.0 target, e.g. with the QNX Toolkit for VS Code (VirtualBox) or
   `mkqnximage` (QEMU).
2. Load the SDP environment:
   - Linux: `source ~/qnx800/qnxsdp-env.sh`
   - Windows: in Command Prompt run `C:\Users\<you>\qnx800\qnxsdp-env.bat`, then `"C:\Program Files\Git\bin\bash.exe"`
3. Run the experiments:
   ```sh
   cd QNX-ChangeGuard
   export CG_TARGET=root@<target-ip>
   qnx/scripts/run_experiments.sh E1 E2         # or E3 E4, E5, E6, E9 ... (qnx/experiments/plan.tsv)
   ```
   The script builds the C program `cg_node.c` with `qcc` as 20 named services, deploys them over SSH, copies `slm`/`slmctl` from the SDP if the
   target lacks them, runs each condition 3 times under an isolated `slm -n /dev/slm-changeguard`, and pulls the raw
   results into `evidence/raw/`. It ends with a summary of `exit=` lines; failed runs are kept, not discarded.
4. Convert and check on the analysis host:
   ```sh
   changeguard evidence import-raw evidence/raw/<run-id> -o evidence/<run-id>.json
   changeguard evidence validate evidence/<run-id>.json
   ```

Safety: only `restart` and `stop` (optionally `-s`) on the `cg_*` demonstration components are allowed, the
script refuses to start if its control path already exists, and nothing touches `/dev/slm` or system services.
