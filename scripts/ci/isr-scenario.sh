#!/usr/bin/env bash
# ISR + ISR_STRICT scenario on the REAL image with a REAL MongoDB replica set.
# Needs mongo-rs.sh to be running (container `mongo-rs`). Usage: isr-scenario.sh <image>
#
# Page: /about (revalidate = 60). Content comes from MongoDB (aboutus).
#   A  DB up,   content V1      -> page shows V1                      (both apps)
#   B  DB DOWN, page goes stale -> STRICT app keeps V1 (never empty); CONTROL app (ISR_STRICT=0) loses V1
#   C  DB up,   content V2      -> page shows V2                      (both apps)
set -uo pipefail
IMG="${1:?image}"
DB=isr_test
fail=0
ok()   { echo "OK   $*"; }
bad()  { echo "FAIL $*"; echo "::error title=isr::$*"; fail=1; }
note() { echo "NOTE $*"; echo "::notice title=isr::$*"; }
mongo_eval() { docker exec mongo-rs mongosh --quiet --eval "$1" 2>/dev/null; }
set_about() { mongo_eval "db.getSiblingDB('$DB').aboutus.updateOne({_id:'about-us'},{\$set:{title:'ISR title',content:'$1',imageUrl:''}},{upsert:true}).acknowledged" | grep -q true; }
page()      { curl -s --max-time 40 "http://127.0.0.1:$1/about" || true; }
primary_up() { mongo_eval 'db.hello().isWritablePrimary' | grep -q '^true$'; }

cat > /tmp/isr.env <<ENV
NEXT_PUBLIC_APP_URL=http://127.0.0.1:3000
NEXT_PUBLIC_NESHAN_API_KEY=isr-dummy
MONGODB_URI=mongodb://127.0.0.1:27017/$DB?replicaSet=rs0
AUTH_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
OTP_HASH_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
MEDIA_PUBLIC_BASE_URL=https://media.example.invalid
SMS_IR_API_KEY=isr-dummy
SMS_IR_LINE_NUMBER=isr-dummy
SMS_IR_OTP_TEMPLATE_ID=isr-dummy
ZARINPAL_MERCHANT_ID=isr-dummy
ZARINPAL_MODE=sandbox
ENV

[ "$(docker inspect -f '{{json .Config.Env}}' "$IMG" | grep -c 'ISR_STRICT=1')" = 1 ] && ok "image has ISR_STRICT=1 baked in" || bad "image lacks ISR_STRICT=1"

set_about "ISR-MARKER-V1" && ok "seeded V1" || { bad "cannot seed DB"; exit 1; }
docker rm -f isr-strict isr-control >/dev/null 2>&1
# The strict app runs with the same hardening as docker-compose.prod.yml (read-only root, tmpfs, limits).
docker run -d --name isr-strict  --network host --env-file /tmp/isr.env -e PORT=3000 \
  --read-only --tmpfs /tmp:rw,noexec,nosuid,size=64m,uid=1001,gid=1001 \
  --tmpfs /app/.next/server/route-cache:rw,noexec,nosuid,size=256m,uid=1001,gid=1001,mode=0750 \
  --tmpfs /app/.next/cache/images:rw,noexec,nosuid,size=128m,uid=1001,gid=1001,mode=0750 \
  --memory 1536m --memory-swap 1536m --cpus 3 --pids-limit 512 \
  --cap-drop ALL --security-opt no-new-privileges:true "$IMG" >/dev/null
docker run -d --name isr-control --network host --env-file /tmp/isr.env -e PORT=3001 -e ISR_STRICT=0 "$IMG" >/dev/null
for p in 3000 3001; do
  for i in $(seq 1 40); do [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:$p/api/health)" = 200 ] && break; sleep 2; done
done

diag() {
  echo "=== DIAGNOSTICS ==="
  echo "-- doc in DB:"; mongo_eval "JSON.stringify(db.getSiblingDB('$DB').aboutus.findOne({_id:'about-us'}))"
  for p in 3000 3001; do
    echo "-- port $p headers /about:"; curl -si --max-time 20 "http://127.0.0.1:$p/about" | head -n 14 | cut -c1-160
    echo "-- port $p body markers: V1=$(page $p | grep -c ISR-MARKER-V1) empty-state-guess=$(page $p | grep -c 'aspect-')"
    echo "-- port $p /api/v1/about-us:"; curl -s --max-time 20 "http://127.0.0.1:$p/api/v1/about-us" | head -c 300; echo
  done
  echo "-- strict log tail:"; docker logs --tail 40 isr-strict 2>&1 | cut -c1-220
  echo "-- control log tail:"; docker logs --tail 15 isr-control 2>&1 | cut -c1-220
  echo "=== END DIAGNOSTICS ==="
}

# Logs are not readable from the API, so diagnostics are emitted as annotations (max 10 per step).
emit_diag() {
  diag > /tmp/diag.txt 2>&1
  python3 - <<'PY'
t = open("/tmp/diag.txt", errors="replace").read()
for i in range(0, min(len(t), 8 * 1500), 1500):
    c = t[i:i + 1500].replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
    print(f"::notice title=isr-diag {i // 1500}::{c}")
PY
}

# wait_for <port> <marker> <max-seconds>: request every 5 s (each request after expiry triggers regeneration)
wait_for() { local end=$((SECONDS + $3)); while [ $SECONDS -lt $end ]; do page "$1" | grep -q "$2" && return 0; sleep 5; done; return 1; }

echo "== A: DB up, V1"
A_FAIL=0
for p in 3000 3001; do wait_for $p ISR-MARKER-V1 ${A_WAIT:-120} && ok "A: port $p shows V1" || { bad "A: port $p never showed V1"; A_FAIL=1; }; done
if [ "$A_FAIL" = 1 ]; then emit_diag; docker rm -f isr-strict isr-control >/dev/null 2>&1; exit 1; fi
A_DONE=$SECONDS

echo "== B: DB DOWN"
docker stop mongo-rs >/dev/null && ok "mongo stopped"
# page must become stale (60 s since last regeneration), then regeneration runs against a dead DB
while [ $((SECONDS - A_DONE)) -lt 70 ]; do sleep 5; done
strict_empty=0; strict_samples=0; control_v1=0; control_samples=0
end=$((SECONDS + 100))
while [ $SECONDS -lt $end ]; do
  if page 3000 | grep -q ISR-MARKER-V1; then :; else strict_empty=$((strict_empty + 1)); fi; strict_samples=$((strict_samples + 1))
  if page 3001 | grep -q ISR-MARKER-V1; then control_v1=$((control_v1 + 1)); fi; control_samples=$((control_samples + 1))
  sleep 5
done
[ "$strict_empty" = 0 ] && ok "B: STRICT app served V1 in all $strict_samples samples (never empty)" || bad "B: STRICT app lost V1 in $strict_empty/$strict_samples samples"
if page 3001 | grep -q ISR-MARKER-V1; then
  echo "::warning title=isr::CONTROL (ISR_STRICT=0) still shows V1 with DB down; the failure mode ISR_STRICT guards against did not reproduce in this run"
else
  ok "B: CONTROL (ISR_STRICT=0) lost V1 as expected (empty page replaced the good one)"
fi
note "B samples: strict_empty=$strict_empty/$strict_samples control_v1=$control_v1/$control_samples"

echo "== C: DB up again, V2"
docker start mongo-rs >/dev/null
for i in $(seq 1 90); do primary_up && break; sleep 1; done
primary_up && ok "mongo PRIMARY again" || { bad "mongo did not come back"; docker logs --tail 20 mongo-rs; }
set_about "ISR-MARKER-V2" && ok "updated content to V2"
for p in 3000 3001; do wait_for $p ISR-MARKER-V2 200 && ok "C: port $p shows V2 (content replaced from DB)" || bad "C: port $p never showed V2"; done

[ "$(docker exec isr-strict find /app/.next/server/route-cache -type f 2>/dev/null | wc -l)" -gt 0 ] && ok "read-only app: ISR files are written to the tmpfs" || bad "read-only app: no ISR file in route-cache"
[ "$(docker logs isr-strict 2>&1 | grep -ciE 'EROFS|read-only file system|ENOSPC')" = 0 ] && ok "read-only app: no write errors in the log" || bad "read-only app: write errors in the log"
echo "--- strict app log (tail):"; docker logs --tail 12 isr-strict 2>&1 | cut -c1-200
docker rm -f isr-strict isr-control >/dev/null 2>&1
exit $fail

