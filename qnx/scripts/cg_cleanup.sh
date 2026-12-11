#!/bin/sh
# Stop a leftover ISOLATED ChangeGuard slm instance (only "slm -n /dev/slm-changeguard").
# Never touches the system slm (/dev/slm) or any other process.
set -u
CTRL=/dev/slm-changeguard
[ "$(id -u)" = "0" ] || { echo "run as root" >&2; exit 2; }
found=0
for pid in $(pidin arg 2>/dev/null | awk -v c="$CTRL" '$0 ~ ("slm -n " c) && $0 !~ /awk/ { print $1 }'); do
    echo "stopping isolated slm pid $pid"; kill -TERM "$pid"; found=1
done
[ $found -eq 0 ] && echo "no isolated ChangeGuard slm instance found"
[ -e "$CTRL" ] && echo "warning: $CTRL still present" || true
