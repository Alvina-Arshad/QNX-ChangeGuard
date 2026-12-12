#!/bin/sh
# ---------------------------------------------------------------------------
# QNX ChangeGuard: controlled SLM restart experiment (runs ON the QNX 8.0 target).
#
# Starts an ISOLATED slm instance (-n /dev/slm-changeguard) with one of the
# repository's demonstration configurations, waits until the subsystem is
# stable, records state, performs exactly ONE allowlisted slmctl operation on
# a cg_* component, waits until stable again, records state, then shuts the
# isolated instance down. The system's own /dev/slm is never used.
#
# Usage (as root):
#   cg_experiment.sh -c <config-name.xml> -t <cg_component> [-o restart|stop] [-s]
#                    [-i <experiment-id>] [-w <timeout-ms>]
#
# Output: $CG_BASE/results/<experiment-id>/
#   raw.tsv          machine-readable transcript (see FORMAT below)
#   config.xml       exact copy of the configuration used
#   events/*.events  lifecycle lines written by the services themselves
#   *.out / *.err    verbatim stdout/stderr of every command
#   DONE             written last; contains the final status
#
# FORMAT of raw.tsv (tab-separated, one record per line):
#   META    <key> <value>
#   PHASE   <realtime_ms> <name> <begin|end> <result>
#   SAMPLE  <phase> <seq> <realtime_ms> <verbatim line of: slmctl "active -v">
#   CMD     <name> <start_ms> <end_ms> <exit_code> <command>
#   ERROR   <realtime_ms> <message>
# ---------------------------------------------------------------------------
set -u

CG_BASE=${CG_BASE:-/data/changeguard}
CTRL=/dev/slm-changeguard
BIN=$CG_BASE/bin
# Our own bin directory comes first: when the target image has no slm/slmctl,
# run_experiments.sh copies the SDP's binaries there (never into system folders).
PATH=$BIN:$PATH; export PATH
TS=$BIN/cg_ts
SAMPLE_MS=200          # interval between state samples
STABLE_SAMPLES=5       # identical consecutive samples required for "stable"
TIMEOUT_MS=30000       # per stabilisation phase

CONFIG=""; TARGET=""; OP=restart; IGNORE_STATELESS=0; ID=""
while getopts "c:t:o:si:w:" opt; do
    case $opt in
        c) CONFIG=$OPTARG ;;
        t) TARGET=$OPTARG ;;
        o) OP=$OPTARG ;;
        s) IGNORE_STATELESS=1 ;;
        i) ID=$OPTARG ;;
        w) TIMEOUT_MS=$OPTARG ;;
        *) echo "usage: $0 -c config.xml -t cg_component [-o restart|stop] [-s] [-i id] [-w ms]" >&2; exit 2 ;;
    esac
done

die() { echo "cg_experiment: $*" >&2; exit 2; }

# ---- allowlist ------------------------------------------------------------
case $OP in restart|stop) ;; *) die "operation '$OP' is not allowlisted (restart|stop)";; esac
case $TARGET in
    cg_logger|cg_sensor|cg_processor|cg_alert|cg_display) ;;
    cg_hub|cg_sess_a|cg_sess_b|cg_sess_stl|cg_stl_a|cg_stl_sess|cg_control) ;;
    cg_rb_bus|cg_rb_motion|cg_rb_safety|cg_rb_vision|cg_rb_planner|cg_rb_gripper|cg_rb_hmi|cg_rb_telemetry) ;;
    *) die "component '$TARGET' is not part of the demonstration subsystem";;
esac
case $CONFIG in
    */*|*..*|"") die "config must be a bare file name inside $CG_BASE/configs";;
    *.xml) ;;
    *) die "config must be an .xml file";;
esac
CONFIG_PATH=$CG_BASE/configs/$CONFIG
[ -f "$CONFIG_PATH" ] || die "config not found: $CONFIG_PATH"
[ -x "$TS" ] || die "missing $TS (deploy build output to $BIN)"
case $ID in *[!A-Za-z0-9._-]*) die "experiment id may contain only A-Z a-z 0-9 . _ -";; esac
[ -n "$ID" ] || ID="exp-$($TS | cut -d' ' -f1)"

[ "$(id -u)" = "0" ] || die "slmctl may only be used by root (QNX slmctl reference)"
command -v slm >/dev/null 2>&1 || die "slm not found on this target"
command -v slmctl >/dev/null 2>&1 || die "slmctl not found on this target"
[ -e "$CTRL" ] && die "$CTRL already exists: another ChangeGuard slm instance is running (see cg_cleanup.sh)"

OUT=$CG_BASE/results/$ID
[ -e "$OUT" ] && die "result directory exists: $OUT"
mkdir -p "$OUT/events" "$CG_BASE/run" || die "cannot create $OUT"
RAW=$OUT/raw.tsv
TAB=$(printf '\t')

now() { $TS | cut -d' ' -f1; }
rec() { (IFS="$TAB"; printf '%s\n' "$*") >> "$RAW"; }
err() { rec ERROR "$(now)" "$*"; echo "cg_experiment: $*" >&2; }

# run <name> <command...>: run a command, keep verbatim output, record timing and exit code
run() {
    _name=$1; shift
    _t0=$(now)
    "$@" > "$OUT/$_name.out" 2> "$OUT/$_name.err"
    _rc=$?
    rec CMD "$_name" "$_t0" "$(now)" "$_rc" "$*"
    return $_rc
}

SLM_PID=""
cleanup() {
    _rc=$?
    trap - EXIT INT TERM HUP
    rec PHASE "$(now)" cleanup begin ""
    if [ -n "$SLM_PID" ] && kill -0 "$SLM_PID" 2>/dev/null; then
        # slm -x defaults to "all": components are terminated when slm terminates.
        kill -TERM "$SLM_PID" 2>/dev/null
        _i=0
        while kill -0 "$SLM_PID" 2>/dev/null && [ $_i -lt 50 ]; do $TS -s 100; _i=$((_i + 1)); done
        kill -0 "$SLM_PID" 2>/dev/null && { err "slm did not exit after SIGTERM; sending SIGKILL"; kill -KILL "$SLM_PID"; }
    fi
    # Whether slm detaches from the shell is not documented. If the control path is still
    # present, stop the slm whose arguments name OUR control path (never /dev/slm).
    if [ -e "$CTRL" ]; then
        for _p in $(pidin arg 2>/dev/null | awk -v c="$CTRL" '$0 ~ ("slm -n " c) && $0 !~ /awk/ { print $1 }'); do
            err "isolated slm still running as pid $_p (detached?); sending SIGTERM"
            rec META slm_detached_pid "$_p"
            kill -TERM "$_p" 2>/dev/null
        done
        _i=0
        while [ -e "$CTRL" ] && [ $_i -lt 50 ]; do $TS -s 100; _i=$((_i + 1)); done
    fi
    # Stop any demonstration process that outlived slm, identified only by the PIDs it logged itself.
    for _f in "$CG_BASE"/run/cg_*.events; do
        [ -f "$_f" ] || continue
        for _p in $(cut -f3 "$_f" | sort -u); do
            if kill -0 "$_p" 2>/dev/null && pidin -p "$_p" arg 2>/dev/null | grep -q "$BIN/cg_"; then
                err "terminating leftover demonstration process $_p"
                kill -TERM "$_p" 2>/dev/null
            fi
        done
        cp "$_f" "$OUT/events/" 2>/dev/null
    done
    [ -e "$CTRL" ] && rec META ctrl_path_after_exit present || rec META ctrl_path_after_exit absent
    rec PHASE "$(now)" cleanup end ""
    echo "exit=$_rc" > "$OUT/DONE"
    echo "Results: $OUT"
    exit $_rc
}
trap cleanup EXIT
trap 'err "interrupted"; exit 130' INT TERM HUP

# sample <phase>: one "active -v" snapshot, recorded line by line
SEQ=0
sample() {
    SEQ=$((SEQ + 1))
    _ts=$(now)
    slmctl -n "$CTRL" "active -v" > "$OUT/.sample" 2>&1
    _rc=$?
    [ $_rc -ne 0 ] && rec SAMPLE "$1" "$SEQ" "$_ts" "#slmctl-exit=$_rc"
    while IFS= read -r _line; do rec SAMPLE "$1" "$SEQ" "$_ts" "$_line"; done < "$OUT/.sample"
}

# wait_stable <phase>: wait until all components are active and the
# "active -v" output is identical for STABLE_SAMPLES consecutive samples.
wait_stable() {
    _phase=$1; _start=$(now); _same=0; _prev=""
    rec PHASE "$_start" "$_phase" begin ""
    slmctl -n "$CTRL" listall > "$OUT/.listall" 2>/dev/null
    _expected=$(grep -c . "$OUT/.listall")
    while :; do
        sample "$_phase"
        _cur=$(cat "$OUT/.sample")
        _active=$(awk '{ for (i = 1; i <= NF; i++) if ($i == "ACTIVE") c++ } END { print c + 0 }' "$OUT/.sample")
        if [ "$_cur" = "$_prev" ] && [ "$_active" -ge "$_expected" ] && [ "$_expected" -gt 0 ]; then
            _same=$((_same + 1))
        else
            _same=0
        fi
        _prev=$_cur
        if [ $_same -ge $((STABLE_SAMPLES - 1)) ]; then
            rec PHASE "$(now)" "$_phase" end stable
            return 0
        fi
        if [ $(( $(now) - _start )) -gt "$TIMEOUT_MS" ]; then
            rec PHASE "$(now)" "$_phase" end timeout
            err "$_phase: subsystem did not stabilise within ${TIMEOUT_MS} ms"
            return 1
        fi
        $TS -s $SAMPLE_MS
    done
}

snapshot() {
    for _q in active listall inactive dead waiting starting stopping; do
        run "$1-$_q" slmctl -n "$CTRL" "$_q -v"
    done
    run "$1-pidin" pidin arg
}

# ---- environment and configuration identification ------------------------
rec META schema changeguard.raw/v1
rec META experiment_id "$ID"
rec META config_name "$CONFIG"
rec META operation "$OP"
rec META target_component "$TARGET"
rec META ignore_stateless "$IGNORE_STATELESS"
rec META control_path "$CTRL"
rec META sample_ms "$SAMPLE_MS"
rec META stable_samples "$STABLE_SAMPLES"
rec META timeout_ms "$TIMEOUT_MS"
rec META started_ms "$(now)"
rec META uname "$(uname -a 2>&1)"
rec META hostname "$(hostname 2>&1)"
rec META qnx_release "$(uname -r 2>&1)"
rec META qnx_machine "$(uname -m 2>&1)"
rec META slm_path "$(command -v slm)"
rec META slmctl_path "$(command -v slmctl)"
rec META config_cksum "$(cksum "$CONFIG_PATH" 2>&1)"
rec META slogger2_running "$(pidin arg 2>/dev/null | grep -c slogger2)"
cp "$CONFIG_PATH" "$OUT/config.xml"
use -i "$(command -v slm)" > "$OUT/slm-use-i.out" 2>&1 || true
# slm build identification from its own usage record (QNX "use -i"), when present.
rec META slm_build "$(grep -E '^(QNX_BUILDID|DATE|VERSION|TAGID|PACKAGE)=' "$OUT/slm-use-i.out" 2>/dev/null | tr '\n' ' ')"
# Host-side revision of the ChangeGuard repository that deployed this run (set by run_experiments.sh).
case ${CG_HOST_REV:-unknown} in *[!A-Za-z0-9._-]*) rec META changeguard_rev invalid ;; *) rec META changeguard_rev "${CG_HOST_REV:-unknown}" ;; esac

# Fresh lifecycle logs for this experiment only (files written by cg_* services).
rm -f "$CG_BASE"/run/cg_*.events

# ---- 1. start isolated slm instance ---------------------------------------
rec PHASE "$(now)" slm_start begin ""
slm -n "$CTRL" -V "$CONFIG_PATH" > "$OUT/slm.out" 2> "$OUT/slm.err" &
SLM_PID=$!
rec META slm_pid "$SLM_PID"
_i=0
while [ ! -e "$CTRL" ] && [ $_i -lt 100 ]; do $TS -s 100; _i=$((_i + 1)); done
if [ ! -e "$CTRL" ]; then rec PHASE "$(now)" slm_start end failed; err "$CTRL did not appear"; exit 1; fi
rec PHASE "$(now)" slm_start end ok

# ---- 2. pre-operation stable state ------------------------------------------
wait_stable pre || exit 1
snapshot pre

# ---- 3. the single allowlisted operation ------------------------------------
FLAGS=""; [ "$IGNORE_STATELESS" = "1" ] && FLAGS="-s "
rec PHASE "$(now)" operation begin ""
run operation slmctl -n "$CTRL" "$OP ${FLAGS}$TARGET"
OP_RC=$?
rec PHASE "$(now)" operation end "exit=$OP_RC"

# ---- 4. post-operation stable state ---------------------------------------
# After "stop" the stopped components stay inactive, so stability means unchanged output only.
if [ "$OP" = "stop" ]; then
    rec PHASE "$(now)" post begin ""
    _prev=""; _same=0; _start=$(now)
    while [ $_same -lt $((STABLE_SAMPLES - 1)) ] && [ $(( $(now) - _start )) -le "$TIMEOUT_MS" ]; do
        $TS -s $SAMPLE_MS; sample post; _cur=$(cat "$OUT/.sample")
        [ "$_cur" = "$_prev" ] && _same=$((_same + 1)) || _same=0; _prev=$_cur
    done
    [ $_same -ge $((STABLE_SAMPLES - 1)) ] && rec PHASE "$(now)" post end stable || rec PHASE "$(now)" post end timeout
else
    wait_stable post
fi
snapshot post
rec META finished_ms "$(now)"
exit 0
