#!/usr/bin/env bash
# Install (or remove) the systemd timers for the storefront scheduled jobs.
#   sudo bash scripts/vps/install-cron.sh              install + enable + start timers
#   sudo bash scripts/vps/install-cron.sh --dry-run    show what would happen
#   sudo bash scripts/vps/install-cron.sh --uninstall  stop, disable and remove
# Safe to run again (idempotent). It never touches the app container or the database.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="$REPO/deploy/systemd"
DEST="${SYSTEMD_DIR:-/etc/systemd/system}"
USE_SYSTEMCTL=1
DRY=0
UNINSTALL=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    --uninstall) UNINSTALL=1 ;;
    --no-systemctl) USE_SYSTEMCTL=0 ;; # used by tests
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

TIMERS=(storefront-notifications-0630.timer storefront-notifications-0730.timer storefront-topup-reconcile.timer)
UNITS=("storefront-cron@.service" "storefront-cron-failed@.service" "${TIMERS[@]}")

run() { if [ "$DRY" = 1 ]; then echo "[dry-run] $*"; else "$@"; fi; }
sc() { [ "$USE_SYSTEMCTL" = 1 ] && run systemctl "$@" || true; }

if [ "$DRY" = 0 ] && [ "$USE_SYSTEMCTL" = 1 ] && [ "$(id -u)" != 0 ]; then
  echo "run as root (sudo)" >&2; exit 1
fi

if [ "$UNINSTALL" = 1 ]; then
  for t in "${TIMERS[@]}"; do sc disable --now "$t"; done
  for u in "${UNITS[@]}"; do run rm -f "$DEST/$u"; done
  sc daemon-reload
  echo "uninstalled storefront timers"
  exit 0
fi

for u in "${UNITS[@]}"; do [ -f "$SRC/$u" ] || { echo "missing $SRC/$u" >&2; exit 1; }; done
for f in cron-run.sh cron-failed.sh run-cron.mjs; do
  [ -f "$REPO/scripts/vps/$f" ] || { echo "missing scripts/vps/$f" >&2; exit 1; }
done
if [ "$REPO" != /opt/storefront/repo ]; then
  echo "warning: units point to /opt/storefront/repo but this checkout is $REPO" >&2
fi
if [ "$USE_SYSTEMCTL" = 1 ] && command -v docker >/dev/null && ! docker inspect storefront-app >/dev/null 2>&1; then
  echo "warning: container storefront-app is not running yet; jobs will fail until it is" >&2
fi

run mkdir -p "$DEST"
for u in "${UNITS[@]}"; do run install -m 0644 "$SRC/$u" "$DEST/$u"; done
run chmod 0755 "$REPO/scripts/vps/cron-run.sh" "$REPO/scripts/vps/cron-failed.sh"
sc daemon-reload
for t in "${TIMERS[@]}"; do sc enable --now "$t"; done
[ "$USE_SYSTEMCTL" = 1 ] && [ "$DRY" = 0 ] && systemctl list-timers 'storefront-*' --no-pager
echo "installed storefront timers"
