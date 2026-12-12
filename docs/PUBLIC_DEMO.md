# Hosted public demo

Live at **<https://qnx-changeguard.onrender.com>** (Render free plan, built from `main`).

ChangeGuard is a local developer tool. By default `changeguard serve` binds to `127.0.0.1`. The hosted demo is a
separate, opt-in mode so that people can try the dashboard without installing anything.

## What the public demo mode changes (`CHANGEGUARD_PUBLIC=1`)

| | Local tool (default) | Public demo |
|---|---|---|
| Bind address | `127.0.0.1` only | `0.0.0.0` (allowed only when `CHANGEGUARD_PUBLIC=1`; otherwise `serve` refuses) |
| Runtime evidence | imported by the user | the repository's 42 real QNX bundles, loaded at start-up through the normal import checks |
| Evidence import / delete | allowed | refused with `403 READ_ONLY_DEMO`; the buttons are hidden |
| Optional LLM | opt-in by the operator, per-request consent | always off |
| Uploaded configurations | private to your machine | visible to other visitors and lost on restart (a notice on every page says so) |
| Host header check | loopback names | loopback names plus the host's own name (`RENDER_EXTERNAL_HOSTNAME`) |

Unchanged in both modes: secure XML parsing, the 16 MiB body limit, no command execution and no endpoint that
reaches a QNX target. Evidence cannot be faked through the demo, because it is read-only.

Tests: `backend/tests/test_public_demo.py` and the public-demo case in `frontend/src/test/pages.test.tsx`.

## Run it with Docker

```sh
docker build -t changeguard-demo .
docker run --rm -p 8000:8000 -e CHANGEGUARD_ALLOWED_HOSTS=localhost changeguard-demo
# open http://localhost:8000
```

## Deploy on Render (free plan)

The repository contains a `Dockerfile` and a `render.yaml` Blueprint (`plan: free`).
On Render: **New → Blueprint**, choose this repository, then **Apply**. The free plan sleeps when idle, so the first
request after a pause takes about a minute.
