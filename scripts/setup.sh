#!/bin/sh
# ---------------------------------------------------------------------------
# QNX ChangeGuard: one-command install of the HOST tool (macOS, Linux, Git Bash).
# Everything stays inside this folder: .venv/ and frontend/node_modules, frontend/dist.
#
#   sh scripts/setup.sh            # install, test, build
#   sh scripts/setup.sh --no-test  # skip the test suites
#   .venv/bin/changeguard serve    # then open http://127.0.0.1:8000
# ---------------------------------------------------------------------------
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
RUN_TESTS=1
[ "${1:-}" = "--no-test" ] && RUN_TESTS=0

sh scripts/verify_env.sh || { echo "setup: fix the missing requirements first" >&2; exit 1; }

PY=""
for c in python3.13 python3.12 python3.11 python3 python; do
    command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null && { PY=$c; break; }
done

echo "==> Python environment (.venv)"
[ -d .venv ] || "$PY" -m venv .venv
if [ -x .venv/bin/python ]; then VPY=.venv/bin/python; BIN=.venv/bin; else VPY=.venv/Scripts/python.exe; BIN=.venv/Scripts; fi
"$VPY" -m pip install -q --upgrade pip
"$VPY" -m pip install -q -e "backend[server,dev]"

echo "==> Dashboard (frontend)"
(cd frontend && npm ci --no-audit --no-fund && npm run build)

if [ $RUN_TESTS -eq 1 ]; then
    echo "==> Tests"
    (cd backend && "../$BIN/pytest" -q)
    (cd frontend && npm test)
fi

echo "==> Smoke check: CLI review of the demonstration pair (exit 1 = the review found a problem, as intended)"
"$BIN/changeguard" review qnx/configs/baseline.xml qnx/configs/updated.xml >/dev/null && rc=0 || rc=$?
[ "$rc" = "1" ] && echo "    ok: impact-increase gate fails on the demonstration pair" || { echo "    unexpected exit $rc" >&2; exit 1; }

echo
echo "Done. Start ChangeGuard with:"
echo "    $BIN/changeguard serve"
echo "and open http://127.0.0.1:8000"
