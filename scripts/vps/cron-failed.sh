#!/usr/bin/env bash
# Called by systemd (OnFailure=) after a scheduled job failed.
# It writes a critical journal line and calls an optional alert hook.
# The hook is where phase 9 connects SMS/e-mail. It gets the job name as $1.
set -uo pipefail
JOB="${1:?job name}"
case "$JOB" in notifications | topup-reconcile) ;; *) exit 2 ;; esac
logger -t storefront-cron -p user.crit -- "CRON FAILED job=$JOB (see: journalctl -u storefront-cron@$JOB.service)" 2>/dev/null || true
echo "CRON FAILED job=$JOB"
HOOK="${STOREFRONT_ALERT_HOOK:-/opt/storefront/alert-hook.sh}"
if [ -x "$HOOK" ]; then
  "$HOOK" "cron-failed" "$JOB" || logger -t storefront-cron -p user.err -- "alert hook failed job=$JOB" 2>/dev/null || true
fi
exit 0
