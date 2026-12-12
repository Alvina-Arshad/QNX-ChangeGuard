# Final test results

Recorded on 2026-12-12 on the development machine: macOS 26.6 on Apple M1, Python 3.11.8, Node 22.
Every number below comes from an actual run.

## Automated tests

| Suite | Command | Result |
|---|---|---|
| Backend: parser, diff, graph, impact model v1–v3, evidence import, validation, experiments, findings, API, assistant, CLI, scenarios | `cd backend && pytest -q` | **163 passed**, 0 failed |
| Frontend: renderer, API client, page states, model history and holdout from the real evidence | `cd frontend && npm test` | **34 passed** in 3 files, 0 failed |
| TypeScript type check | `cd frontend && npx tsc -b` | **0 errors** |
| Production build | `cd frontend && npm run build` | **built** |
| GitHub Actions CI (backend, frontend, self-review with the Action) | pull request #1 (`dev` → `main`), commit `5aba135` | **3 of 3 jobs passed** (first run on GitHub) |

## CLI exit codes (0 pass, 1 check failed, 2 usage error)

| Command | Expected | Actual |
|---|---|---|
| `changeguard check qnx/configs/baseline.xml` | 0 | 0 |
| `changeguard check qnx/configs/updated.xml` | 0 | 0 |
| `changeguard check qnx/configs/mixed.xml` | 0 | 0 |
| `changeguard check qnx/configs/holdout.xml` | 0 | 0 |
| `changeguard review qnx/configs/baseline.xml qnx/configs/updated.xml` | 1 (impact increased) | 1 |
| `… --fail-on invalid` | 0 | 0 |
| `changeguard check examples/scenarios/03-circular-dependency/updated.xml` | 1 | 1 |
| `changeguard check examples/scenarios/06-external-entity/updated.xml` | 1 (unsafe XML rejected) | 1 |
| `changeguard review nonexistent.xml x.xml` | 2 | 2 |

## Runtime evidence

| Check | Result |
|---|---|
| Bundles validated with `changeguard evidence validate` (model v3) | **42 of 42 consistent**, 0 import warnings |
| Same bundles against model v1 | E2 ×3, E4 ×3, E5b ×3, E6b ×3 and E6d ×3 report discrepancies, which reproduces the original findings |
| Repeatability | 10 of 10 conditions: all three runs show the same per-component outcome |
| Recorded predictions unchanged since registration | checked by `tests/test_experiments.py` |
| Holdout E9a–E9d (12 runs) | **12 of 12 consistent with v3**; repeatable 4 of 4 conditions; 0 import warnings |

## Prediction counts on the development runs (per component, per run)

| Model | Exact correct | Exact wrong | Conditional (not counted as correct) |
|---|---|---|---|
| v1 (original) | 78 | 48 | 48 |
| v2 | 78 | 21 | 75 |
| v3 (current) | 78 | 0 | 96 |
| Observed rule R1 | 174 | 0 | — |

v3 and R1 were derived from these runs, so their development counts are not validation.
Holdout (`holdout.xml`, predictions frozen before the runs):

| Model | Firm predictions correct | Firm predictions wrong | Conditional (not counted as correct) |
|---|---|---|---|
| v1 (original) | 72 | 12 | 12 |
| v2 | 72 | 6 | 18 |
| **v3 (current, frozen)** | **72** | **0** | 24 |
| Rule R1 | 96 | 0 | — |

## Browser checks

The pages were checked in Chrome through puppeteer at 1440×900 and 1366×768, in the Hybrid and Dark themes:
Overview, Configuration review, Service architecture, Impact simulator, Runtime validation (Predicted vs
observed, Uncertainty explorer, Experiment matrix, Experimental findings), Engineering assistant, and Tests &
reports. Every page loaded with no page errors and no horizontal overflow.

## Security review

| Check | Result |
|---|---|
| Tracked files scanned for personal names, e-mail addresses, local user paths, passwords, private keys and API keys | none found |
| QNX SDP files, `slm`/`slmctl` binaries, licence files, disk images | none in the repository |
| Raw evidence | contains QNX's own `slm` build stamp (`use -i`), kept on purpose to identify the tested build; no user data |
| Server | binds to 127.0.0.1, loopback `Host` headers only, 16 MiB body limit, no endpoint reaches a target |
| QNX VM | VirtualBox host-only network (192.168.56.0/24), not reachable from outside the Windows laptop; no credentials in the repository |
| Dependency licences | all permissive (MIT, BSD, Apache-2.0, ISC, PSF, MPL-2.0 for `certifi`/`lightningcss`, OFL-1.1 fonts); see `THIRD_PARTY.md`. Own code: Apache-2.0 |

## Clean installation

Fresh `git clone -b dev` of commit `5aba135` into an empty folder, then `sh scripts/setup.sh`: virtual
environment, backend install, `npm ci`, dashboard build, both test suites (backend **163 passed**, frontend
**32 passed**) and the CLI smoke check (`impact-increase` gate fails on the demonstration pair, as intended)
all completed. No QNX installation, account or API key was needed.
