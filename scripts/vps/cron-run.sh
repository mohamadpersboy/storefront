#!/usr/bin/env bash
# Run one scheduled job inside the running app container.
#   cron-run.sh <notifications|topup-reconcile>
# - The secret never leaves the container: `docker exec` uses the container's own env.
# - One lock for all jobs: two jobs never run at the same time.
# - A busy lock is logged and counted as "skipped", not as a failure.
# - Every run writes a status file for monitoring (phase 9).
set -uo pipefail

JOB="${1:-}"
case "$JOB" in
  notifications | topup-reconcile) ;;
  *) echo "usage: cron-run.sh <notifications|topup-reconcile>" >&2; exit 2 ;;
esac

HERE="$(cd "$(dirname "$0")" && pwd)"
CONTAINER="${STOREFRONT_CONTAINER:-storefront-app}"
LOCK="${STOREFRONT_CRON_LOCK:-/run/lock/storefront-cron.lock}"
STATE_DIR="${STOREFRONT_STATE_DIR:-${STATE_DIRECTORY:-/var/lib/storefront}}/cron"
SCRIPT="$HERE/run-cron.mjs"

mkdir -p "$STATE_DIR"
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
log() { logger -t storefront-cron -p "user.$1" -- "job=$JOB $2" 2>/dev/null || true; echo "job=$JOB $2"; }
write_status() {
  printf '%s %s %s\n' "$1" "$(now)" "$JOB" > "$STATE_DIR/$JOB.status.tmp" \
    && mv -f "$STATE_DIR/$JOB.status.tmp" "$STATE_DIR/$JOB.status"
  [ "$1" = ok ] && printf '%s\n' "$(now)" > "$STATE_DIR/$JOB.last-success"
  return 0
}

exec 9>"$LOCK"
if ! flock -n 9; then
  log warning "skipped: another cron job is still running"
  write_status skipped
  exit 0
fi

if [ ! -r "$SCRIPT" ]; then log err "missing $SCRIPT"; write_status fail; exit 1; fi

docker exec -i "$CONTAINER" node - "$JOB" < "$SCRIPT"
rc=$?
if [ "$rc" -eq 0 ]; then
  log info "ok"
  write_status ok
  exit 0
fi
log err "FAILED exit=$rc"
write_status fail
exit 1
