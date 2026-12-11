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
selected=("$@")
while IFS=$'\t' read -r exp config target op flags repeats description; do
    [[ -z "$exp" || "$exp" == \#* ]] && continue
    if (( ${#selected[@]} )) && [[ ! " ${selected[*]} " == *" $exp "* ]]; then continue; fi
    sflag=""; [[ "$flags" == "-s" ]] && sflag="-s"
    for ((r = 1; r <= repeats; r++)); do
        id="${exp}-r${r}-${RUN_TAG}"
        echo "==> $id: $description"
        ssh $SSH_OPTS "$CG_TARGET" "CG_BASE=$REMOTE $REMOTE/bin/cg_experiment.sh -c $config -t $target -o $op $sflag -i $id" || \
            echo "    experiment exited non-zero; results are still collected (marked in DONE)"
        scp -r $SSH_OPTS "$CG_TARGET:$REMOTE/results/$id" "$LOCAL_RESULTS/" || { echo "    no results for $id"; continue; }
        changeguard evidence import-raw "$LOCAL_RESULTS/$id" -o "$BUNDLES/$id.json" && echo "    bundle: $BUNDLES/$id.json"
    done
done < "$PLAN"

echo "==> Done. Import bundles in the ChangeGuard UI (Runtime Evidence Lab) or run:"
echo "    changeguard evidence validate $BUNDLES/<id>.json"
