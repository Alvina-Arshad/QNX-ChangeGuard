#!/bin/sh
# ---------------------------------------------------------------------------
# QNX ChangeGuard: environment check for the HOST tool (macOS, Linux, Git Bash).
# Read-only: it installs nothing and changes nothing.
#
#   sh scripts/verify_env.sh
#
# Required: Python >= 3.11, Node.js >= 22.12 with npm.
# Optional: only for running the experiments on a QNX 8.0 target (qcc, make, ssh).
# Exit 0 when every REQUIRED item is present, 1 otherwise.
# ---------------------------------------------------------------------------
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
fail=0

ok()   { printf '  [ok]       %s\n' "$*"; }
bad()  { printf '  [MISSING]  %s\n' "$*"; fail=1; }
opt()  { printf '  [optional] %s\n' "$*"; }
info() { printf '  [info]     %s\n' "$*"; }

# version_ge "3.11.8" 3 11  -> true when major.minor >= 3.11
version_ge() {
    _maj=$(echo "$1" | cut -d. -f1); _min=$(echo "$1" | cut -d. -f2)
    [ "$_maj" -gt "$2" ] 2>/dev/null && return 0
    [ "$_maj" -eq "$2" ] 2>/dev/null && [ "$_min" -ge "$3" ] 2>/dev/null
}

echo "Host tool (required)"
PY=""
for c in python3.13 python3.12 python3.11 python3 python; do
    if command -v "$c" >/dev/null 2>&1; then
        v=$("$c" -c 'import sys; print("%d.%d.%d" % sys.version_info[:3])' 2>/dev/null) || continue
        if version_ge "$v" 3 11; then PY=$c; ok "Python $v ($c)"; break; fi
    fi
done
[ -n "$PY" ] || bad "Python >= 3.11 (python.org, Homebrew 'python@3.11', or 'py -3.11' on Windows)"

if command -v node >/dev/null 2>&1; then
    v=$(node -p 'process.versions.node' 2>/dev/null)
    if version_ge "$v" 22 12; then ok "Node.js $v"; else bad "Node.js >= 22.12 (found $v; see .nvmrc)"; fi
else
    bad "Node.js >= 22.12 (nodejs.org, nvm, or Homebrew 'node@22')"
fi
command -v npm >/dev/null 2>&1 && ok "npm $(npm -v 2>/dev/null)" || bad "npm (ships with Node.js)"
command -v git >/dev/null 2>&1 && ok "git $(git --version | cut -d' ' -f3)" || opt "git (only needed to clone)"

echo
echo "Project state"
if [ -x "$ROOT/.venv/bin/changeguard" ] || [ -x "$ROOT/.venv/Scripts/changeguard.exe" ]; then
    ok "virtual environment with the changeguard CLI (.venv)"
else
    info "not installed yet: run  sh scripts/setup.sh"
fi
[ -d "$ROOT/frontend/node_modules" ] && ok "frontend dependencies installed" || info "frontend dependencies not installed yet"
[ -f "$ROOT/frontend/dist/index.html" ] && ok "dashboard built (frontend/dist)" || info "dashboard not built yet"
if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:8000 -sTCP:LISTEN >/dev/null 2>&1; then
    info "port 8000 is in use (changeguard may already be running, or use: changeguard serve --port 8001)"
fi

echo
echo "QNX runtime experiments (optional; not needed for the host tool)"
command -v qcc  >/dev/null 2>&1 && ok "qcc (QNX SDP 8.0 environment sourced)" || opt "qcc not on PATH: source qnxsdp-env.sh on an x86_64 Linux/Windows host (docs/QNX_SETUP.md)"
command -v make >/dev/null 2>&1 && ok "make" || opt "make"
command -v ssh  >/dev/null 2>&1 && ok "ssh/scp" || opt "ssh/scp"
[ -n "${CG_TARGET:-}" ] && ok "CG_TARGET=$CG_TARGET" || opt "CG_TARGET not set (e.g. root@<target-ip>)"
case "$(uname -m 2>/dev/null)" in
    arm64|aarch64) opt "this host is arm64: QNX SDP 8.0 host tools need an x86_64 Linux or Windows host" ;;
esac

echo
if [ $fail -eq 0 ]; then echo "Required tools are present."; else echo "Install the MISSING items above, then run this check again."; fi
exit $fail
