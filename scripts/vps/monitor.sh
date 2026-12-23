#!/usr/bin/env bash
# shellcheck disable=SC1090
# Light host monitor, run every minute by storefront-monitor.timer (bash + curl + docker inspect; no daemon).
# Checks: containers, app /api/health + /api/ready, HTTPS (production mode), certificate expiry, disk, RAM, CPU load.
# Alerts: after 2 failed runs in a row, then every 6 h while failing; one RECOVERED message at the end.
# The hook gets:  <kind> <check> <message>   kind = monitor-alert | monitor-recovered   (same hook as cron-failed.sh)
#   monitor.sh          normal run (state kept in /opt/storefront/state/monitor)
#   monitor.sh --once   print every check, no state, no alerts; exit 1 if any check fails
# Limit: it runs ON the VPS, so it cannot see a dead VPS or a blocked network. Add an outside check (runbook).
set -uo pipefail
BASE="${STOREFRONT_DIR:-/opt/storefront}"
ENVF="${EDGE_ENV:-$BASE/edge.env}"
DOCKER="${DOCKER_BIN:-docker}"; CURL="${CURL_BIN:-curl}"
HOOK="${STOREFRONT_ALERT_HOOK:-$BASE/alert-hook.sh}"
STATE="${MONITOR_STATE_DIR:-$BASE/state/monitor}"
APP_URL="${APP_URL:-http://127.0.0.1:3000}"
DISK_MAX="${DISK_MAX_PCT:-85}"; MEM_MIN_MB="${MEM_MIN_MB:-600}"; CERT_DAYS="${CERT_MIN_DAYS:-14}"
FAILS_TO_ALERT="${FAILS_TO_ALERT:-2}"; REPEAT_S="${ALERT_REPEAT_S:-21600}"
ONCE=0; [ "${1:-}" = "--once" ] && ONCE=1
DOMAIN=""; EDGE_MODE=""
# shellcheck source=scripts/vps/edge-lib.sh
. "$(dirname "$0")/edge-lib.sh"
RESULTS=()   # "name|ok/fail|message"
# edge.env is parsed with grep, never executed. A missing file is fine (edge not set up yet); a bad one is an alert.
if [ -f "$ENVF" ] && ! edge_load_env "$ENVF" 2>/dev/null; then RESULTS+=("edge-env|fail|$ENVF has unexpected characters (settings not loaded)"); DOMAIN=""; EDGE_MODE=""; fi

res() { RESULTS+=("$1|$2|$3"); }
container() {
  local c="$1" out; out="$("$DOCKER" inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}nohealth{{end}}' "$c" 2>/dev/null)" || out="missing"
  if [ "$out" = "running healthy" ]; then res "container-$c" ok "$out"; else res "container-$c" fail "state: $out"; fi
}
http_ok() { # name url [extra curl args]
  local n="$1" u="$2"; shift 2
  if "$CURL" -fsS -o /dev/null --max-time 5 "$@" "$u" 2>/dev/null; then res "$n" ok "200"; else res "$n" fail "no 2xx from $u"; fi
}

container storefront-app; container storefront-mongo
case "$EDGE_MODE" in bootstrap | production) container storefront-nginx ;; esac
http_ok app-health "$APP_URL/api/health"
http_ok app-ready "$APP_URL/api/ready"
if [ "$EDGE_MODE" = production ] && [ -n "$DOMAIN" ]; then
  http_ok https-health "https://$DOMAIN/api/health" --resolve "$DOMAIN:443:127.0.0.1"   # also proves the certificate is valid
  cert="${LE_DIR:-$BASE/letsencrypt}/live/$DOMAIN/fullchain.pem"
  if [ -f "$cert" ]; then
    if openssl x509 -checkend $((CERT_DAYS * 86400)) -noout -in "$cert" >/dev/null 2>&1; then res cert-expiry ok "valid for more than ${CERT_DAYS} days"
    else res cert-expiry fail "certificate ends in less than ${CERT_DAYS} days or is expired: $(openssl x509 -enddate -noout -in "$cert" 2>/dev/null)"; fi
  else res cert-expiry fail "no certificate file"; fi
fi
pct="$(df --output=pcent / 2>/dev/null | tail -1 | tr -dc 0-9)"
if [ -n "$pct" ] && [ "$pct" -lt "$DISK_MAX" ]; then res disk ok "${pct}% used"; else res disk fail "${pct:-?}% used (limit ${DISK_MAX}%)"; fi
mem_kb="$(awk '/^MemAvailable:/{print $2}' "${MEMINFO:-/proc/meminfo}" 2>/dev/null)"
if [ -n "$mem_kb" ] && [ $((mem_kb / 1024)) -ge "$MEM_MIN_MB" ]; then res ram ok "$((mem_kb / 1024)) MiB available"; else res ram fail "$((${mem_kb:-0} / 1024)) MiB available (min ${MEM_MIN_MB})"; fi
# Backup state is written every hour by backupctl (watch). Checked only where the production backup is installed.
BK="${BACKUP_HEALTH_FILE:-$BASE/backups-production/state/production-health.json}"
if [ -d "$BASE/backups-production" ] || [ -n "${BACKUP_HEALTH_FILE:-}" ]; then
  bk="$(python3 -I -c 'import datetime as d,json,sys
h=json.load(open(sys.argv[1])); a=d.datetime.strptime(h["at_utc"],"%Y-%m-%dT%H:%M:%SZ")
old=(d.datetime.utcnow()-a).total_seconds()/3600
print("ok" if not h["problems"] and old<4 else "problems: %s, last check %.1f h ago" % (",".join(h["problems"]) or "none",old))' "$BK" 2>/dev/null)" || bk="no backup health file"
  if [ "$bk" = ok ]; then res backup ok "ok"; else res backup fail "$bk"; fi
fi
# Scheduled site jobs (cron-run.sh writes these files). A job that never ran here is not checked.
CRON="${CRON_STATE_DIR:-/var/lib/storefront/cron}"
for j in notifications topup-reconcile; do
  [ -f "$CRON/$j.status" ] || continue
  read -r cs _ < "$CRON/$j.status" || cs="?"
  if [ "$cs" = fail ]; then res "cron-$j" fail "last run failed"
  elif [ -z "$(find "$CRON/$j.last-success" -mmin -1560 2>/dev/null)" ]; then res "cron-$j" fail "no success in the last 26 h"
  else res "cron-$j" ok "$cs"; fi
done
read -r _ l5 _ < "${LOADAVG:-/proc/loadavg}" 2>/dev/null || l5=0
cores="$(nproc 2>/dev/null || echo 1)"
if awk -v l="$l5" -v c="$cores" 'BEGIN{exit !(l <= c*1.5)}'; then res cpu ok "load5=$l5 cores=$cores"; else res cpu fail "load5=$l5 on $cores cores"; fi

if [ "$ONCE" = 1 ]; then
  rc=0; for r in "${RESULTS[@]}"; do IFS='|' read -r n s m <<<"$r"; printf '%-28s %-5s %s\n' "$n" "$s" "$m"; [ "$s" = ok ] || rc=1; done; exit $rc
fi

mkdir -p "$STATE"; bad=0; now="$(date +%s)"
fire() { # kind name msg
  logger -t storefront-monitor -p user.crit -- "$1 $2: $3" 2>/dev/null || true
  if [ -x "$HOOK" ]; then "$HOOK" "$1" "$2" "$3" || logger -t storefront-monitor -p user.err -- "alert hook failed ($2)" 2>/dev/null || true; fi
}
for r in "${RESULTS[@]}"; do
  IFS='|' read -r n s m <<<"$r"; f="$STATE/$n"; fails=0; last=0
  [ -f "$f" ] && read -r fails last < "$f"
  if [ "$s" = ok ]; then
    [ "$last" != 0 ] && fire monitor-recovered "$n" "$m"
    rm -f "$f"
  else
    fails=$((fails + 1)); [ "$fails" -lt "$FAILS_TO_ALERT" ] || bad=1
    if [ "$fails" -ge "$FAILS_TO_ALERT" ] && { [ "$last" = 0 ] || [ $((now - last)) -ge "$REPEAT_S" ]; }; then fire monitor-alert "$n" "$m"; last="$now"; fi
    echo "$fails $last" > "$f"
  fi
done
# The ISR cache is empty after every container start (tmpfs). Warm the pages once per start, also after a crash or
# reboot. A failed warm-up is tried again in the next run.
started="$("$DOCKER" inspect -f '{{.State.StartedAt}}' storefront-app 2>/dev/null)"
if [ -n "$started" ] && [ "$started" != "$(cat "$STATE/warmed-start" 2>/dev/null)" ] && [[ " ${RESULTS[*]} " == *"app-ready|ok|"* ]]; then
  WARMUP_TRIES=1 timeout 25 "${WARMUP_BIN:-$(dirname "$0")/warmup.sh}" >/dev/null 2>&1 && printf '%s\n' "$started" > "$STATE/warmed-start"
fi
# Outside alert without SMS: nginx serves this file as https://<media domain>/status. UptimeRobot watches it.
# It exists only while every check is good, so any problem becomes a 404. It says nothing about the reason.
if [ -d "$BASE/nginx/conf.d" ]; then
  if [ "$bad" = 0 ]; then mkdir -p "$BASE/nginx/conf.d/status" && echo OK > "$BASE/nginx/conf.d/status/ok" && chmod 0755 "$BASE/nginx/conf.d/status" && chmod 0644 "$BASE/nginx/conf.d/status/ok"
  else rm -f "$BASE/nginx/conf.d/status/ok"; fi
fi
exit 0
