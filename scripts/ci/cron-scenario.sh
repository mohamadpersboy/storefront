#!/usr/bin/env bash
# Phase 8 scenario on the REAL image + REAL MongoDB replica set (needs mongo-rs.sh running).
# Runs the real VPS wrappers (cron-run.sh, warmup.sh) against a container, exactly as systemd/update.sh do.
# Usage: cron-scenario.sh <image>
set -uo pipefail
IMG="${1:?image}"
DB=cron_test
APP=cron-app
fail=0
ok()   { echo "OK   $*"; }
bad()  { echo "FAIL $*"; echo "::error title=cron::$*"; fail=1; }
mongo_eval() { docker exec mongo-rs mongosh --quiet --eval "$1" 2>/dev/null; }
status_file() { cat "/tmp/cron-state/cron/$1.status" 2>/dev/null || echo missing; }

CRON_SECRET_VALUE="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
WARMUP_SECRET_VALUE="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
cat > /tmp/cron.env <<ENV
NEXT_PUBLIC_APP_URL=http://127.0.0.1:3000
NEXT_PUBLIC_NESHAN_API_KEY=cron-dummy
MONGODB_URI=mongodb://127.0.0.1:27017/$DB?replicaSet=rs0
AUTH_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
OTP_HASH_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
CRON_SECRET=$CRON_SECRET_VALUE
WARMUP_SECRET=$WARMUP_SECRET_VALUE
FTP_HOST=cron-dummy
FTP_PORT=21
FTP_USER=cron-dummy
FTP_PASSWORD=cron-dummy
FTP_ROOT_DIR=/cron-dummy
FTP_PUBLIC_BASE_URL=https://media.example.invalid
SMS_IR_API_KEY=cron-dummy
SMS_IR_LINE_NUMBER=cron-dummy
SMS_IR_OTP_TEMPLATE_ID=cron-dummy
ZARINPAL_MERCHANT_ID=cron-dummy
ZARINPAL_MODE=sandbox
ENV

mongo_eval "db.getSiblingDB('$DB').aboutus.updateOne({_id:'about-us'},{\$set:{title:'Cron title',content:'Cron scenario content for the about page, long enough to count as real text.',imageUrl:''}},{upsert:true}).acknowledged" | grep -q true \
  && ok "seeded about page" || { bad "cannot seed DB"; exit 1; }

docker rm -f "$APP" >/dev/null 2>&1
docker run -d --name "$APP" --network host --env-file /tmp/cron.env -e PORT=3000 "$IMG" >/dev/null
healthy=0
for i in $(seq 1 40); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:3000/api/health)" = 200 ] && { healthy=1; break; }
  sleep 2
done
[ "$healthy" = 1 ] && ok "app healthy" || { bad "app not healthy"; docker logs --tail 40 "$APP"; docker rm -f "$APP" >/dev/null; exit 1; }

export STOREFRONT_CONTAINER="$APP" STOREFRONT_CRON_LOCK=/tmp/cron-lock STOREFRONT_STATE_DIR=/tmp/cron-state
rm -rf /tmp/cron-state

# 1) each job, run twice (idempotency), through the real wrapper (docker exec ... node - <job>)
for job in notifications topup-reconcile; do
  for run in 1 2; do
    if bash scripts/vps/cron-run.sh "$job" >/tmp/cron-out.txt 2>&1; then ok "$job run $run exit 0"; else bad "$job run $run failed: $(tail -n 3 /tmp/cron-out.txt | tr '\n' ' ')"; fi
  done
  case "$(status_file "$job")" in ok\ *) ok "$job status file = ok";; *) bad "$job status file = $(status_file "$job")";; esac
  [ -s "/tmp/cron-state/cron/$job.last-success" ] && ok "$job last-success written" || bad "$job last-success missing"
done

# 2) a wrong secret must be rejected by the real app
code="$(curl -s -o /dev/null -w '%{http_code}' -H 'Authorization: Bearer not-the-secret' http://127.0.0.1:3000/api/v1/cron/notifications)"
[ "$code" = 401 ] && ok "cron route rejects a wrong secret (401)" || bad "cron route answered $code for a wrong secret"

# 3) warm-up through the real wrapper; must verify real HTML for the six pages
if WARMUP_TRIES=3 WARMUP_WAIT=5 bash scripts/vps/warmup.sh >/tmp/warm-out.txt 2>&1; then ok "warm-up OK"; else bad "warm-up failed: $(tail -n 6 /tmp/warm-out.txt | tr '\n' ' ')"; fi
n="$(grep -c '^warm-up /' /tmp/warm-out.txt || true)"
[ "$n" = 6 ] && ok "warm-up reported 6 pages" || bad "warm-up reported $n pages"
WARMUP_TRIES=1 bash scripts/vps/warmup.sh >/dev/null 2>&1 && ok "warm-up second run OK (idempotent)" || bad "warm-up second run failed"

# 4) the public side must not expose the internal route to other Host headers
auth_header="Authorization: Bearer ${WARMUP_SECRET_VALUE}"
code="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Host: shop.example.com' -H "$auth_header" http://127.0.0.1:3000/api/internal/warmup)"
[ "$code" = 404 ] && ok "warm-up hidden for a public Host (404)" || bad "warm-up answered $code for a public Host"

# 5) no secret in container logs
if docker logs "$APP" 2>&1 | grep -q -e "$CRON_SECRET_VALUE" -e "$WARMUP_SECRET_VALUE"; then bad "secret found in container logs"; else ok "no secrets in container logs"; fi

docker rm -f "$APP" >/dev/null 2>&1
[ "$fail" = 0 ] && echo "cron scenario: ALL OK" || echo "cron scenario: FAILED"
exit "$fail"
