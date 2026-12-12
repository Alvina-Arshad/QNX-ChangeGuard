#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Host-side driver: deploy the demonstration subsystem to a QNX 8.0 target over
# SSH, run the experiment plan, fetch the raw results and convert them into
# ChangeGuard evidence bundles.
#
#   export CG_TARGET=root@192.168.122.50     # from: mkqnximage --getip
#   export CG_PLATFORM=x86_64                # or aarch64le
#   qnx/scripts/run_experiments.sh [experiment-id ...]   # default: whole plan
#
# An id selects that plan row; a group id selects every condition of the group,
# e.g. "E5" runs E5a and E5b, "E6" runs E6a to E6d. Every run gets its own result
# directory <id>-r<n>-<UTC tag>; earlier results are never overwritten.
#
# Requires: QNX SDP 8.0 environment sourced (qcc on PATH), ssh/scp access to the
# target as root, and the ChangeGuard CLI installed on the host.
# ---------------------------------------------------------------------------
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
: "${CG_TARGET:?set CG_TARGET=user@host of the QNX target}"
PLATFORM=${CG_PLATFORM:-x86_64}
REMOTE=${CG_BASE:-/data/changeguard}
PLAN=${CG_PLAN:-$ROOT/qnx/experiments/plan.tsv}
LOCAL_RESULTS=${CG_RESULTS:-$ROOT/evidence/raw}
BUNDLES=${CG_BUNDLES:-$ROOT/evidence}
# MACs=hmac-sha2-512 matches the QNX Toolkit's own ssh command (ssh -m hmac-sha2-512).
SSH_OPTS=${CG_SSH_OPTS:-"-o ConnectTimeout=10 -o MACs=hmac-sha2-512"}
RUN_TAG=$(date -u +%Y%m%dT%H%M%SZ)
HOST_REV=$(git -C "$ROOT" rev-parse --short=12 HEAD 2>/dev/null || echo unknown)

# Check the requested ids before building or touching the target.
selected=("$@")
wanted() {  # exact plan id, or a group id followed by one condition letter (E5 -> E5a, E5b)
    (( ${#selected[@]} )) || return 0
    local s
    for s in ${selected[@]+"${selected[@]}"}; do
        [[ "$1" == "$s" || "$1" =~ ^${s}[a-z]$ ]] && return 0
    done
    return 1
}
for s in ${selected[@]+"${selected[@]}"}; do
    [[ "$s" =~ ^E[0-9]+[a-z]?$ ]] || { echo "invalid experiment id: $s (expected e.g. E3, E5 or E5a)" >&2; exit 2; }
    grep -qE "^${s}[a-z]?"$'\t' "$PLAN" || { echo "unknown experiment id: $s (see $PLAN)" >&2; exit 2; }
done

echo "==> Building demonstration services for $PLATFORM"
command -v qcc >/dev/null || { echo "qcc not found: source ~/qnx800/qnxsdp-env.sh" >&2; exit 2; }
make -C "$ROOT/qnx/services" PLATFORM="$PLATFORM"

echo "==> Deploying to $CG_TARGET:$REMOTE"
ssh $SSH_OPTS "$CG_TARGET" "mkdir -p $REMOTE/bin $REMOTE/configs $REMOTE/run $REMOTE/results"
scp $SSH_OPTS "$ROOT/qnx/services/build/$PLATFORM"/cg_* "$CG_TARGET:$REMOTE/bin/"
scp $SSH_OPTS "$ROOT"/qnx/configs/*.xml "$CG_TARGET:$REMOTE/configs/"
scp $SSH_OPTS "$HERE/cg_experiment.sh" "$HERE/cg_cleanup.sh" "$CG_TARGET:$REMOTE/bin/"
# Default mkqnximage/Toolkit images may not contain slm and slmctl. If the target has
# none, copy the SDP's own binaries for this platform into $REMOTE/bin (only there).
if ! ssh $SSH_OPTS "$CG_TARGET" "PATH=$REMOTE/bin:\$PATH; command -v slm >/dev/null && command -v slmctl >/dev/null"; then
    : "${QNX_TARGET:?QNX_TARGET is not set: source the SDP environment (qnxsdp-env)}"
    for tool in slm slmctl; do
        src=""
        for d in usr/sbin sbin usr/bin bin; do
            [[ -f "$QNX_TARGET/$PLATFORM/$d/$tool" ]] && { src="$QNX_TARGET/$PLATFORM/$d/$tool"; break; }
        done
        [[ -n "$src" ]] || { echo "$tool is neither on the target nor in $QNX_TARGET/$PLATFORM" >&2; exit 2; }
        echo "    target has no $tool: copying $src"
        scp $SSH_OPTS "$src" "$CG_TARGET:$REMOTE/bin/$tool"
    done
fi
ssh $SSH_OPTS "$CG_TARGET" "chmod 755 $REMOTE/bin/*"

mkdir -p "$LOCAL_RESULTS" "$BUNDLES"
HAVE_CLI=1
command -v changeguard >/dev/null || { HAVE_CLI=0; echo "    note: changeguard CLI not on PATH; raw results are kept, convert them later with 'changeguard evidence import-raw'"; }
SUMMARY=()
while IFS=$'\t' read -r exp config target op flags repeats description; do
    [[ -z "$exp" || "$exp" == \#* ]] && continue
    wanted "$exp" || continue
    sflag=""; [[ "$flags" == "-s" ]] && sflag="-s"
    for ((r = 1; r <= repeats; r++)); do
        id="${exp}-r${r}-${RUN_TAG}"
        echo "==> $id: $description"
        ssh $SSH_OPTS "$CG_TARGET" "CG_BASE=$REMOTE CG_HOST_REV=$HOST_REV $REMOTE/bin/cg_experiment.sh -c $config -t $target -o $op $sflag -i $id" < /dev/null || \
            echo "    experiment exited non-zero; results are still collected (marked in DONE)"
        if ! scp -r $SSH_OPTS "$CG_TARGET:$REMOTE/results/$id" "$LOCAL_RESULTS/" < /dev/null; then
            echo "    no results for $id"; SUMMARY+=("$id  NO RESULTS"); continue
        fi
        SUMMARY+=("$id  $(cat "$LOCAL_RESULTS/$id/DONE" 2>/dev/null || echo 'DONE missing')")
        if (( HAVE_CLI )); then
            changeguard evidence import-raw "$LOCAL_RESULTS/$id" -o "$BUNDLES/$id.json" < /dev/null && echo "    bundle: $BUNDLES/$id.json"
        fi
    done
done < "$PLAN"

echo "==> Summary (exit=0 means the run finished normally; other runs are kept, not discarded)"
for line in ${SUMMARY[@]+"${SUMMARY[@]}"}; do echo "    $line"; done

echo "==> Done. Import bundles in the ChangeGuard UI (Runtime Evidence Lab) or run:"
echo "    changeguard evidence validate $BUNDLES/<id>.json"
