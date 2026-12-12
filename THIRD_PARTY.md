# Third-party software

QNX ChangeGuard's own code is licensed under the Apache License 2.0 ([LICENSE](LICENSE)). It depends on the
open-source packages below, installed from PyPI and npm. None of them is copied into this repository, and no
QNX SDP files, QNX binaries, licence keys or target images are included.

Checked on 2026-12-12 from the installed package metadata (`importlib.metadata` for Python, each package's
`package.json` for npm).

## Python (backend)

| Package | Licence | Use |
|---|---|---|
| defusedxml | PSF-2.0 | safe XML parsing (runtime) |
| networkx | BSD-3-Clause | dependency graph (runtime) |
| pydantic, pydantic-core | MIT | data models (runtime) |
| fastapi | MIT | HTTP API (`server` extra) |
| starlette | BSD-3-Clause | used by FastAPI |
| uvicorn, httptools, uvloop, watchfiles, websockets | BSD-3-Clause / MIT | ASGI server (`server` extra) |
| anthropic | MIT | optional LLM rephrasing (`llm` extra, off by default) |
| pytest, httpx | MIT / BSD-3-Clause | tests only (`dev` extra) |
| certifi | MPL-2.0 | CA bundle pulled in by httpx; used unmodified |

Other transitive packages are MIT, BSD or Apache-2.0.

## JavaScript (frontend)

| Package | Licence |
|---|---|
| react, react-dom, react-router-dom | MIT |
| @xyflow/react (React Flow) | MIT |
| recharts | MIT |
| lucide-react | ISC |
| @fontsource-variable/inter, @fontsource-variable/jetbrains-mono | SIL OFL 1.1 (fonts) |

Build and test tooling (Vite, Tailwind CSS, TypeScript, Vitest and their dependencies): 129 MIT, 19 ISC,
6 Apache-2.0, 5 BSD, 2 BlueOak-1.0.0 (`graceful-fs`, `lru-cache`), 2 MPL-2.0 (`lightningcss`, used unmodified
by the build only) and 1 MIT AND ISC AND BSD-3-Clause (`victory-vendor`).

## QNX

QNX SDP 8.0, `slm`, `slmctl`, `qcc` and QNX target images are proprietary to BlackBerry QNX and are **not**
part of this repository. Reproducing the runtime experiments requires your own QNX licence (a free
non-commercial licence is available from qnx.com). The C demonstration services in `qnx/services/` are original
code that uses documented QNX APIs.
