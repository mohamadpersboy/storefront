#!/usr/bin/env bash
# shellcheck disable=SC1090
# EXAMPLE alert hook. Copy to /opt/storefront/alert-hook.sh (root:root, mode 0750).
# Called by cron-failed.sh and monitor.sh as:  alert-hook.sh <kind> <name> [message]
#   kind = cron-failed | monitor-alert | monitor-recovered | cert-renew-failed
# By default it ONLY writes to the journal. Real SMS (costs money) is sent only if BOTH are true:
#   1) /opt/storefront/secrets/alert.env exists (mode 0600) with: SMSIR_API_KEY= SMSIR_LINE= ALERT_MOBILES=0912...,0935...
#   2) ALERT_SMS_ENABLE=1 is set in that file.
# NOT VERIFIED: the sms.ir request below was never sent from this repository.
set -uo pipefail
kind="${1:-?}"; name="${2:-?}"; msg="${3:-}"
text="Storefront $kind: $name ${msg}"; text="${text:0:140}"
logger -t storefront-alert -p user.crit -- "$text" 2>/dev/null || true
ENVF=/opt/storefront/secrets/alert.env
[ -f "$ENVF" ] || exit 0
set -a; . "$ENVF"; set +a
[ "${ALERT_SMS_ENABLE:-0}" = 1 ] || exit 0
[ -n "${SMSIR_API_KEY:-}" ] && [ -n "${SMSIR_LINE:-}" ] && [ -n "${ALERT_MOBILES:-}" ] || { echo "alert.env incomplete" >&2; exit 1; }
mobiles="$(printf '%s' "$ALERT_MOBILES" | sed 's/[^0-9,]//g; s/,/","/g')"
payload="$(printf '{"lineNumber":%s,"messageText":"%s","mobiles":["%s"]}' "$SMSIR_LINE" "$(printf '%s' "$text" | sed 's/[\\"]/ /g')" "$mobiles")"
curl -fsS --max-time 15 -X POST https://api.sms.ir/v1/send/bulk -H "X-API-KEY: $SMSIR_API_KEY" -H 'Content-Type: application/json' -d "$payload" >/dev/null
