# QNX ChangeGuard — Predict, Validate & Explain

QNX Global Hackathon 2026 entry, category **Developer Tooling & Host Tools**.
A host tool that parses QNX SLM (System Launch & Monitor) configurations, diffs them, predicts the
restart impact of changes, validates those predictions against **real** QNX 8.0 runtime evidence,
and explains the result in terms of the evidence.

## Non-negotiable rules

1. **Never fabricate QNX runtime results.** Runtime evidence only comes from bundles captured on a real
   QNX target by `qnx/scripts/`. Static predictions, synthetic examples and runtime evidence are three
   separate provenance classes (`static`, `synthetic`, `runtime`). Every data object carries its class, and the UI shows it.
2. **No hardcoded success.** The UI renders only what the API returns. Empty, loading and error states
   are real states. Features that are unavailable or untested are labelled as such.
3. **Never execute anything from uploaded XML.** Parsing is pure analysis. The only commands ever run
   on a target are the allowlisted experiment operations in `qnx/scripts/` against the isolated
   demo subsystem.
4. **Isolated SLM subsystem only.** The demo uses its own `slm -n /dev/slm-changeguard` control path.
   Never touch `/dev/slm` or real system services.
5. **Secure XML.** Use `defusedxml`. Reject DTD entity expansion and external entities. Report
   `<!ENTITY ... SYSTEM ...>` includes as *unsupported construct*. Never resolve them.
6. **The privileged control path is local only.** The live-experiment trigger (SSH to target) is disabled by
   default, binds to 127.0.0.1, and accepts only an enum of operations. It never takes free-text commands.
7. **LLM is optional.** Deterministic explanations come first. An external provider is called only with an explicit
   per-request consent flag. Config content is never sent without consent. Never invent QNX APIs.
8. Never commit QNX SDP files, licence keys, target images, credentials or `.env`.
9. No paid services without the user's approval. Keep dependencies minimal.
10. Docs must describe what is actually implemented. Report real test results.
11. One successful experiment does **not** prove production safety or real-time behaviour. Say so in the
    UI and reports.

## Verified SLM semantics (from QNX SDP 8.0 docs, slm & slmctl pages)

- Root `SLM:system`. Children: `SLM:component name=`, `SLM:module name=` (with `SLM:member` text, wildcards allowed, no depends).
- Component children: `command` (mandatory, `launch="builtin critical pathname session"`), `args`, `cd`,
  `debug`, `depend` (`state="session|stateless"`), `envvar` (`clear=`), `groups`, `priority` (e.g. `10r`; f/r/o),
  `repair` (`default|none|stop|restart`, `backoff=` seconds), `rlimit`, `runmask`, `stderr/stdin/stdout` (`iomode=`),
  `stop` (signal; `stop=`, `child=`, `timeout=` ms), `tty`, `type`, `user`,
  `waitfor` (`wait="none|delay|pathname|exits|blocks"`, `polltime="poll:timeout"` ms; delay in ms).
- There is **no** `SLM:restart` or `SLM:sched` element. Recovery = `SLM:repair` + `slm -r/-R/-b`.
- `session` dep: when the prerequisite stops or restarts, the dependent is stopped first.
  `stateless` dep: the dependent is unaffected.
- `slmctl` restart = (1) stop dependents, (2) stop component, (3) start component, (4) start dependents that can start.
- `slmctl [-n path] "start [-dv] c" | "stop [-sv] c" | "restart [-dsv] c"`; queries `active [-v] [-p pid]`, `dead`,
  `inactive`, `initialized`, `listall`, `needs`, `starting`, `stopping`, `usedby`, `waiting`.
  `-v` output: `command ACTIVE|INACTIVE state [pid]`. Only UID 0 can run slmctl.
- `-s` = "ignore any stateless dependencies when stopping components". `-d` (start/restart) = debug mode
  (start with the `SLM:debug` argument list); it does NOT concern dependents.
- Circular dependencies are an SLM error. Editing XML does **not** restart anything: slm reads config at startup.

### Documented ambiguities (do not paper over; resolve by experiment and record the evidence)
- Whether the `SLM:` prefix is optional. The parser accepts both, and an unprefixed file gets a warning.
- The default `depend` state when the `state` attribute is absent. The model marks it `unspecified` and predicts both ways.
- The exact effect of `restart` with vs without `-s` on stateless dependents. The simulator has two modes.
- slm/slmctl exit codes are undocumented.
- Isolated instance via `-n` is implied, not explicitly documented.

## Host environment (inspected 2026-12-11)
- macOS 26.6 on **Apple M1 (arm64), 8 GB RAM, ~21 GB free disk**.
- Python 3.13.7 / 3.11.8, Node 21.1.0 (upgrade to Node 22 LTS recommended), Git, gh, Docker 29.7, Homebrew, cmake.
- No QNX SDP, no QNX Software Center, no QEMU installed.
- **SDP 8.0 host tools and QNX Toolkit support only Linux/Windows x86_64 hosts. The QEMU quickstart docs assume Ubuntu+KVM.**
  The runtime path is therefore an external x86_64 Linux/Windows host or a Raspberry Pi target (see docs/QNX_SETUP.md when written).

## Layout
```
backend/changeguard/   slm/ (parser, model, diff), graph.py, impact.py, validation.py,
                       explain.py, report.py, evidence.py, api/, cli.py
backend/tests/         pytest
frontend/              Vite + React + TS + Tailwind + React Flow + Recharts
qnx/services/          C demo services (cg_sensor, cg_processor, cg_alert, cg_logger, cg_display), qcc Makefile
qnx/configs/           baseline/updated SLM XML for demo subsystem
qnx/scripts/           on-target experiment script (allowlisted ops) + host pull script
evidence/              captured runtime bundles (real only, JSON, with timestamps + config sha256)
examples/scenarios/    synthetic test-lab scenarios (labelled synthetic); 09–11 are the industry examples
scripts/               verify_env.sh (read-only prerequisite check), setup.sh (one-command host install)
docs/                  ARCHITECTURE.md, QNX_SETUP.md, CODELAB.md, DEMO.md
.github/workflows/     CI + example config-review action
```

## Commands
- Python: `source .venv/bin/activate` (Python 3.11 venv; package installed editable from `backend/`)
- Tests: `cd backend && pytest -q`
- CLI: `changeguard check|review|impact …` (exit 0 pass / 1 check failed / 2 usage error)
- Node 22 is keg-only (Node 21 stays default): `export PATH=/opt/homebrew/opt/node@22/bin:$PATH` before npm.
- Frontend: `cd frontend && npm test && npm run build`. Dev: `changeguard serve` + `npm run dev` (5173, proxies /api).
- `changeguard serve` = API on 127.0.0.1:8000 plus `frontend/dist` if built; OpenAPI at `/api/docs`.
  `CHANGEGUARD_DB` overrides the SQLite path (default `backend/.data/changeguard.db`).

## Implementation notes
- `slm/safe_xml.py`: expat with namespaces OFF (the undeclared `SLM:` prefix breaks ElementTree), defusedxml exceptions.
- `impact.py`: lower bound (certain) / upper bound (possible) to represent the documented ambiguities. Do not collapse them.
- Model versions (`impact.MODEL_VERSIONS`): v1 = original reading (`-s` leaves stateless dependents), kept callable so its E2
  discrepancy stays reproducible; v2 = `restart -s` stateless dependents *possible* (Q-STATELESS-WITH-S, from E2); v3 (current) = `stop -s` too
  (Q-STATELESS-STOP-S, from E6b/E6d), holdout E9a–E9d on `holdout.xml` with predictions frozen first. Never edit evidence bundles to fit a model.
- Experiment programme (`experiments.py`): `qnx/experiments/plan.tsv` (E1–E9d; group ids E5, E6, E9), predictions recorded
  before runs in `qnx/experiments/predictions.json` (append-only via `changeguard experiments preregister`; never edit
  entries by hand), matrix at `GET /api/experiments`. New configs/components need: allowlist in `cg_experiment.sh`,
  Makefile SERVICES, component name = binary name = `-n` name (enforced by `tests/test_experiments.py`).
  `findings.py` builds the Experimental findings view (`GET /api/findings`) from stored bundles under every model version.
- Scenario expectations live in `examples/scenarios/*/scenario.json` and are enforced by `tests/test_scenarios.py`.
- Frontend: render only API data; every page needs loading/error/empty states. Write effects with block bodies:
  current Chrome returns a Promise from `scrollIntoView`, and an expression-bodied effect then crashes React.
- Layout: `.ws` page column (`index.css`); `.ws-fill` sections share the viewport height on desktop and must
  contain their own scroll. Scroll containers must be positioned (`relative`) or sr-only labels escape and
  stretch the page. Overview detail lives in drawers (`?panel=`), not on the dashboard.
- Synthetic evidence (`synthetic.py`) is for tests and the test scenarios only; `POST /api/evidence` rejects it.
- `backend/pyproject.toml` must not reference files outside `backend/` (current setuptools refuses them).
- The API accepts only loopback Host headers and bodies ≤ 16 MiB (tests use host `testserver`).

## Milestone status (2026-12-12)
M0–M3 ✅ · M4 ✅ compiled with qcc, E1–E6d + holdout E9a–E9d ×3 each (42 runs) on a QNX 8.0 Toolkit VirtualBox target (E7, E8 not run) · M5 ✅ (synthetic + 42 real bundles) · M6 ✅ ·
M7 ✅ (redesigned: welcome + 7 screens, 4 themes, verified in Chrome) · M8 ✅ deterministic (LLM only fake-client tested) · M9 ✅ docs. Technical + readiness audit done (clean-checkout install verified; 3 industry examples).
Runtime evidence (`evidence/`, 30 runs on baseline/updated/mixed): `-s` made SLM follow stateless edges for restart (E2, E4, E5b → v2) and stop (E6b, E6d → v3, current); v1 and v2 kept reproducible. Holdout E9a–E9d (holdout.xml, 12 runs, predictions frozen first): v3 0 wrong firm predictions, v2 6, v1 12. PROJECT_STATUS.md is the source of truth for verified results and limitations: keep it current.
