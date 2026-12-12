# Final test results

Recorded on 2026-12-12 for the final submission. Every number below comes from an actual run.
Development machine: macOS 26.6 on Apple M1, Python 3.11.8, Node 22. CI: GitHub-hosted Ubuntu runners.

## Automated tests

| Suite | Command | Result |
|---|---|---|
| Backend (pytest): parser, diff, graph, impact models v1–v3, evidence import, validation, experiments matrix, findings, API, assistant, CLI, scenarios | `cd backend && pytest -q` | **169 passed**, 0 failed (163 before the public demo mode; +6 in `test_public_demo.py`) |
| Frontend (Vitest): renderer, API client, page states, model history and holdout from the real evidence | `cd frontend && npm test` | **35 passed** in 3 files, 0 failed (+1 public demo case) |
| TypeScript type check | `cd frontend && npx tsc -b` | **0 errors** |
| Production build | `cd frontend && npm run build` | **built** |
| GitHub Actions CI: backend, frontend, self-review (runs the repository's own Action) | pull request #2, commit `a4de14b` | **3 of 3 jobs passed** |
| Earlier CI runs | pull request #1, commits `5aba135`, `75f9053` | 3 of 3 passed each time |

## Clean installation

Fresh `git clone -b dev` of commit `a4de14b` into an empty folder, then `sh scripts/setup.sh`: exit 0. It created the
virtual environment, installed the backend, ran `npm ci` and the dashboard build, ran both test suites (backend
**163 passed**, frontend **34 passed**) and the CLI smoke check (`impact-increase` fails on the demonstration
pair, as intended). The clone contained all 42 evidence bundles, and `changeguard evidence validate` reported
E9d-r1 as CONSISTENT under model v3. No QNX installation, account or API key was needed.

## CLI exit codes (0 pass, 1 check failed, 2 usage error)

| Command | Expected | Actual |
|---|---|---|
| `changeguard check qnx/configs/{baseline,updated,mixed,holdout}.xml` | 0 | 0 (each) |
| `changeguard review qnx/configs/baseline.xml qnx/configs/updated.xml` | 1 (impact increased) | 1 |
| `… --fail-on invalid` | 0 | 0 |
| `changeguard check examples/scenarios/03-circular-dependency/updated.xml` | 1 | 1 |
| `changeguard check examples/scenarios/06-external-entity/updated.xml` | 1 (unsafe XML rejected) | 1 |
| `changeguard impact qnx/configs/holdout.xml cg_rb_bus --operation stop -s` | 0 | 0 |
| `changeguard experiments matrix` | 0 | 0 |
| `changeguard review nonexistent.xml x.xml` | 2 | 2 |

## Runtime evidence

| Check | Result |
|---|---|
| Bundles in `evidence/` | **42** (14 conditions × 3 runs, 4 configurations), all with provenance `runtime`, 0 import warnings |
| Validated with `changeguard evidence validate` against the current model v3 | **42 of 42 consistent** |
| Against model v1 | E2, E4, E5b, E6b, E6d, E9b and E9d report discrepancies (3 runs each), which reproduces the historical findings |
| Against model v2 | E6b, E6d and E9d report discrepancies (3 runs each) |
| Repeatability | 14 of 14 conditions: all three runs show the same per-component outcome |
| Recorded predictions | unchanged since registration, and E9 recorded before its runs (pinned by `tests/test_experiments.py`) |

## Prediction counts (per component, per run; conditional predictions are never counted as correct)

| Model | Development, 30 runs: correct · wrong · conditional | Holdout, 12 runs: correct · wrong · conditional |
|---|---|---|
| v1 (original) | 78 · 48 · 48 | 72 · 12 · 12 |
| v2 | 78 · 21 · 75 | 72 · 6 · 18 |
| v3 (current) | 78 · 0 · 96 | 72 · 0 · 24 |
| Observed rule R1 | 174 · 0 · — | 96 · 0 · — |

v3 and R1 were derived from the development runs, so only the holdout column tests them.

## Browser checks (Chrome via puppeteer, against the running app with the 42 runs)

22 interaction checks passed:

- guided demo: loads the demonstration pair, opens step 1 and reaches step 7 of 7;
- command palette and keyboard shortcuts;
- what-if edit;
- sidebar collapse;
- theme switch and persistence;
- assistant answer with diagram and sources;
- all scenarios run;
- the three industry examples;
- an uploaded robotics pair;
- node selection;
- report downloads (HTML and Markdown);
- evidence import rejects synthetic and malformed bundles.

One check first failed because my test script still expected an empty database ("Runtime validation pending").
After that stale assertion was corrected, it passed: the app rejects the bad bundles and nothing is shown as
verified. Screenshot pages loaded with no page errors and no horizontal overflow.

## Public codelab

https://alvina-arshad.github.io/QNX-ChangeGuard/ was opened in a fresh browser profile without logging in:

- HTTP 200, with the tutorial title;
- 0 page errors and 0 broken images;
- every link into the repository returned 200.

## Security and licences

| Check | Result |
|---|---|
| Tracked files scanned for personal names, e-mail addresses, local user paths, passwords, private keys, API keys | none found |
| QNX SDP files, `slm`/`slmctl` binaries, licence files, disk images, `.env` | none in the repository |
| Raw evidence | contains QNX's own `slm` build stamp (`use -i`), kept on purpose to identify the tested build; no user data |
| Server | binds to 127.0.0.1, loopback `Host` headers only, 16 MiB body limit, no endpoint reaches a target |
| QNX VM | VirtualBox host-only network, not reachable from outside the Windows laptop; no target credentials in the repository |
| Licence | GitHub detects **Apache-2.0** (`LICENSE`) on the default branch `main`; `backend/pyproject.toml` and `frontend/package.json` declare Apache-2.0 |
| Dependency licences | all permissive (MIT, BSD, Apache-2.0, ISC, PSF; MPL-2.0 for `certifi` and `lightningcss`; OFL-1.1 fonts), see `THIRD_PARTY.md` |

## Public demo mode (added 2026-12-12, after the run above)

- `docker build --platform linux/amd64 .` succeeded; the container started with `CHANGEGUARD_PUBLIC=1`.
- `/api/health` reported `public_demo: true`, 42 runtime experiments, LLM unavailable; `/api/experiments` 42 runs, 14 conditions, 12 holdout.
- `POST /api/evidence` returned 403; a request with an unknown `Host` header returned 400.
- Chrome (1440×900) opened all 8 screens of the container: notice present on each, no page errors, no 5xx responses.
