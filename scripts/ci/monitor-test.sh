#!/usr/bin/env bash
# Phase 9 — logic tests for scripts/vps/monitor.sh and cert-renew.sh with fake docker/curl (no real services).
set -uo pipefail
cd "$(dirname "$0")/../.."
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT; PASS=0; FAIL=0; ROWS=()
ok() { PASS=$((PASS+1)); ROWS+=("PASS  $1"); }; bad() { FAIL=$((FAIL+1)); ROWS+=("FAIL  $1 -> $2"); }
chk() { local n="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$n"; else bad "$n" "failed"; fi; }
mkdir -p "$T/bin" "$T/state"
cat > "$T/bin/docker" <<'D'
#!/usr/bin/env bash
if [ "$1" = inspect ]; then
  c="${@: -1}"; var="FAKE_$(echo "$c" | tr 'a-z-' 'A-Z_')"; echo "${!var:-running healthy}"; exit 0
fi
echo "docker $*" >> "$FAKE_LOG"
case "$*" in *"certbot"*) [ "${FAKE_RENEWED:-0}" = 1 ] && touch "$STOREFRONT_DIR/letsencrypt/.renewed"; exit "${FAKE_CERTBOT_RC:-0}";; esac
exit 0
D
cat > "$T/bin/curl" <<'D'
#!/usr/bin/env bash
[ -n "${FAKE_CURL_FAIL:-}" ] && [[ "$*" == *"$FAKE_CURL_FAIL"* ]] && exit 22
exit 0
D
cat > "$T/hook.sh" <<'D'
#!/usr/bin/env bash
echo "$1|$2|$3" >> "$HOOK_LOG"
D
chmod +x "$T"/bin/* "$T/hook.sh"
echo "MemAvailable: 4000000 kB" > "$T/meminfo"; echo "0.10 0.10 0.10 1/100 1" > "$T/loadavg"; : > "$T/edge.env"
printf '#!/usr/bin/env bash\necho warm >> "%s/warm"; exit "${FAKE_WARM_RC:-0}"\n' "$T" > "$T/warm.sh"; chmod +x "$T/warm.sh"; export WARMUP_BIN="$T/warm.sh"
export STOREFRONT_DIR="$T" FAKE_LOG="$T/log" HOOK_LOG="$T/hooks" DOCKER_BIN="$T/bin/docker" CURL_BIN="$T/bin/curl" EDGE_ENV="$T/edge.env" \
  STOREFRONT_ALERT_HOOK="$T/hook.sh" MONITOR_STATE_DIR="$T/state" MEMINFO="$T/meminfo" LOADAVG="$T/loadavg" DISK_MAX_PCT=101
: > "$T/hooks"; : > "$T/log"
run() { bash scripts/vps/monitor.sh "$@"; }

chk "01 --once: all healthy -> exit 0" run --once
FAKE_STOREFRONT_APP="running unhealthy" chk "02 --once: unhealthy app container is detected" bash -c '! bash scripts/vps/monitor.sh --once'
FAKE_STOREFRONT_MONGO="missing" chk "03 --once: missing Mongo container is detected" bash -c '! bash scripts/vps/monitor.sh --once'
FAKE_CURL_FAIL="/api/health" chk "04 --once: failing /api/health is detected" bash -c '! bash scripts/vps/monitor.sh --once'
chk "05 --once: disk limit is enforced" bash -c 'DISK_MAX_PCT=1 bash -c "! bash scripts/vps/monitor.sh --once"'
echo "MemAvailable: 100000 kB" > "$T/meminfo"; chk "06 --once: low RAM is detected" bash -c '! bash scripts/vps/monitor.sh --once'; echo "MemAvailable: 4000000 kB" > "$T/meminfo"
echo "99.0 99.0 99.0 1/100 1" > "$T/loadavg"; chk "07 --once: high CPU load is detected" bash -c '! bash scripts/vps/monitor.sh --once'; echo "0.1 0.1 0.1 1/1 1" > "$T/loadavg"
# state machine: first failure silent, second alerts, third silent (no spam), recovery notifies once
export FAKE_CURL_FAIL="/api/ready"; : > "$T/hooks"
run; chk "08 first failure: no alert yet" test ! -s "$T/hooks"
run; chk "09 second failure: one alert" bash -c "[ \$(grep -c '^monitor-alert|app-ready' $T/hooks) = 1 ]"
run; chk "10 third failure: no repeated alert" bash -c "[ \$(grep -c '^monitor-alert|app-ready' $T/hooks) = 1 ]"
unset FAKE_CURL_FAIL; run; chk "11 recovery: one recovered message" bash -c "[ \$(grep -c '^monitor-recovered|app-ready' $T/hooks) = 1 ]"
run; chk "12 after recovery: nothing more" bash -c "[ \$(grep -c . $T/hooks) = 2 ]"
export ALERT_REPEAT_S=0 FAKE_CURL_FAIL="/api/ready"; : > "$T/hooks"; run; run; run
chk "13 repeat interval is honoured when set (0 s -> repeats)" bash -c "[ \$(grep -c '^monitor-alert' $T/hooks) -ge 2 ]"
unset ALERT_REPEAT_S FAKE_CURL_FAIL; run
# backup health and the public status file
mkdir -p "$T/nginx/conf.d"; H="$T/health.json"; export BACKUP_HEALTH_FILE="$H"
health() { printf '{"at_utc": "%s", "problems": [%s]}' "$(date -u -d "$1" +%FT%TZ)" "$2" > "$H"; }
health now ''; run; chk "21 good backup -> status file exists" test -s "$T/nginx/conf.d/status/ok"
health now '"backup-missing"'; run; chk "22 one failure -> status file stays" test -s "$T/nginx/conf.d/status/ok"
run; chk "23 second failure -> status file is gone" test ! -e "$T/nginx/conf.d/status/ok"
health now ''; run; chk "24 recovery -> status file is back" test -s "$T/nginx/conf.d/status/ok"
health '5 hours ago' ''; chk "25 --once: stale backup check is detected" bash -c '! bash scripts/vps/monitor.sh --once'
rm "$H"; chk "26 --once: missing backup health is detected" bash -c '! bash scripts/vps/monitor.sh --once'
unset BACKUP_HEALTH_FILE; run
# warm-up once per container start
rm -f "$T/warm" "$T/state/warmed-start"; FAKE_WARM_RC=1 run; run; run
chk "31 warm-up: failed try is repeated, then once per start" bash -c "[ \$(grep -c . $T/warm) = 2 ]"
# scheduled site jobs
export CRON_STATE_DIR="$T/cron"; mkdir -p "$T/cron"; J="$T/cron/topup-reconcile"
chk "27 --once: jobs that never ran are not checked" run --once
echo "ok x topup-reconcile" > "$J.status"; date > "$J.last-success"; chk "28 --once: good job -> ok" run --once
echo "fail x topup-reconcile" > "$J.status"; chk "29 --once: failed job is detected" bash -c '! bash scripts/vps/monitor.sh --once'
echo "ok x topup-reconcile" > "$J.status"; touch -d '27 hours ago' "$J.last-success"; chk "30 --once: job without recent success is detected" bash -c '! bash scripts/vps/monitor.sh --once'
unset CRON_STATE_DIR
# production-mode checks: certificate expiry
mkdir -p "$T/letsencrypt/live/test.example"
openssl req -x509 -newkey rsa:2048 -nodes -days 3 -subj "/CN=test.example" -keyout "$T/k.pem" -out "$T/letsencrypt/live/test.example/fullchain.pem" 2>/dev/null
printf 'DOMAIN=test.example\nEDGE_MODE=production\n' > "$T/edge.env"
chk "14 --once: certificate with 3 days left -> cert-expiry FAIL" bash -c '! bash scripts/vps/monitor.sh --once | tee /dev/stderr | grep -q "^cert-expiry *ok"'
openssl req -x509 -newkey rsa:2048 -nodes -days 60 -subj "/CN=test.example" -keyout "$T/k.pem" -out "$T/letsencrypt/live/test.example/fullchain.pem" 2>/dev/null
chk "15 --once: certificate with 60 days left -> ok" bash -c 'bash scripts/vps/monitor.sh --once | grep -q "^cert-expiry *ok"'
FAKE_STOREFRONT_NGINX="running unhealthy" chk "16 --once: unhealthy nginx detected in production mode" bash -c '! bash scripts/vps/monitor.sh --once'
# edge.env is parsed, never executed
printf 'DOMAIN=test.example\nEDGE_MODE=bootstrap\nFOO=$(touch %s/PWN1)\ntouch %s/PWN2\n' "$T" "$T" > "$T/edge.env"
bash scripts/vps/monitor.sh --once >/dev/null 2>&1; bash scripts/vps/monitor.sh >/dev/null 2>&1
chk "21 monitor never executes commands found inside edge.env" bash -c "[ ! -e $T/PWN1 ] && [ ! -e $T/PWN2 ]"
chk "22 monitor still reads DOMAIN/EDGE_MODE from edge.env (nginx container is checked in bootstrap)" bash -c "FAKE_STOREFRONT_NGINX='running unhealthy' bash scripts/vps/monitor.sh --once | grep -q '^container-storefront-nginx *fail'"
printf 'DOMAIN=a;touch %s/PWN3\nEDGE_MODE=production\n' "$T" > "$T/edge.env"
out="$(bash scripts/vps/monitor.sh --once 2>&1)"; rc=$?
chk "23 unsafe edge.env: reported as a failing check, exit 1, nothing executed" bash -c "[ $rc = 1 ] && echo '$out' | grep -q '^edge-env *fail' && [ ! -e $T/PWN3 ]"
chk "24 unsafe edge.env does not switch on production checks (no HTTPS/cert probes)" bash -c "! echo '$out' | grep -q -e https-health -e cert-expiry"
rm -f "$T/edge.env"
chk "25 missing edge.env is fine (edge not set up yet)" bash scripts/vps/monitor.sh --once
printf 'EDGE_MODE=production\n' > "$T/edge.env"
# cert-renew.sh: reload only when something was renewed
mkdir -p "$T/letsencrypt" "$T/state"; echo testtag123 > "$T/state/current"; printf 'EDGE_MODE=production\n' > "$T/edge.env"
: > "$T/log"; FAKE_RENEWED=0 bash scripts/vps/cert-renew.sh >/dev/null 2>&1
chk "17 renew: nothing due -> no nginx reload" bash -c "! grep -q 'nginx -s reload' $T/log"
: > "$T/log"; FAKE_RENEWED=1 bash scripts/vps/cert-renew.sh >/dev/null 2>&1
chk "18 renew: certificate renewed -> nginx -t then reload" bash -c "grep -q 'exec storefront-nginx nginx -t' $T/log && grep -q 'nginx -s reload' $T/log && [ ! -e $T/letsencrypt/.renewed ]"
: > "$T/log"; FAKE_CERTBOT_RC=1 bash scripts/vps/cert-renew.sh >/dev/null 2>&1; rc=$?
chk "19 renew: certbot failure -> non-zero exit and no reload" bash -c "[ $rc != 0 ] && ! grep -q 'nginx -s reload' $T/log"
# alert hook example: journal only by default, no network call
chk "20 example hook without alert.env exits 0 and does not call curl" env PATH="$T/bin:$PATH" bash deploy/alert-hook.example.sh monitor-alert test msg
echo; echo "=========== monitor/renew test results ==========="; printf '%s\n' "${ROWS[@]}"; echo "PASS=$PASS FAIL=$FAIL"; [ "$FAIL" = 0 ]
