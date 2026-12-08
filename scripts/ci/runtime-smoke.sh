#!/usr/bin/env bash
# Runtime checks on the REAL built image. Usage: runtime-smoke.sh <image>
set -uo pipefail
IMG="${1:?image}"
fail=0
ok()  { echo "OK   $*"; }
bad() { echo "FAIL $*"; echo "::error title=runtime-smoke::$*"; fail=1; }

# 1) non-root, uid 1001
uid="$(docker run --rm --entrypoint id "$IMG" -u 2>&1)"
[ "$uid" = "1001" ] && ok "default user uid=$uid" || bad "default user uid=$uid (expected 1001)"

# 2) npm/npx/corepack/yarn are gone, node still works
missing="$(docker run --rm --entrypoint sh "$IMG" -c 'for c in npm npx corepack yarn; do command -v $c; done' 2>&1)"
[ -z "$missing" ] && ok "npm/npx/corepack/yarn absent" || bad "tools still present: $missing"
docker run --rm --entrypoint node "$IMG" -e 'console.log("node", process.version)' || bad "node does not run"

# 3) no secret names or values in image config/history
leak="$(docker history --no-trunc "$IMG" | grep -E 'AUTH_SECRET|OTP_HASH_SECRET|FTP_PASSWORD|WARMUP_SECRET|CRON_SECRET|SMS_IR_API_KEY|build-dummy' || true)"
env_leak="$(docker inspect -f '{{json .Config.Env}}' "$IMG" | grep -E 'AUTH_SECRET|OTP_HASH_SECRET|FTP_|WARMUP_SECRET|CRON_SECRET|SMS_IR|MONGODB_URI|ZARINPAL' || true)"
[ -z "$leak" ] && ok "no secret names/values in docker history" || bad "secret-like text in docker history"
[ -z "$env_leak" ] && ok "no secret env in image config" || bad "secret env in image config"

# 4) size (report; hard ceiling 900 MB)
size="$(docker image inspect -f '{{.Size}}' "$IMG")"
mb=$((size / 1024 / 1024))
echo "::notice title=image size::${mb} MB"
[ "$mb" -le 900 ] && ok "image size ${mb} MB" || bad "image too large: ${mb} MB"

# 5) run, health, restart
cat > /tmp/smoke.env <<ENV
NEXT_PUBLIC_APP_URL=http://127.0.0.1:3000
NEXT_PUBLIC_NESHAN_API_KEY=smoke-dummy
MONGODB_URI=mongodb://127.0.0.1:1/smoke_dummy
AUTH_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
OTP_HASH_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
FTP_HOST=smoke-dummy
FTP_PORT=21
FTP_USER=smoke-dummy
FTP_PASSWORD=smoke-dummy
FTP_ROOT_DIR=/smoke-dummy
FTP_PUBLIC_BASE_URL=https://media.example.invalid
SMS_IR_API_KEY=smoke-dummy
SMS_IR_LINE_NUMBER=smoke-dummy
SMS_IR_OTP_TEMPLATE_ID=smoke-dummy
ZARINPAL_MERCHANT_ID=smoke-dummy
ZARINPAL_MODE=sandbox
ENV
docker rm -f smoke >/dev/null 2>&1
docker run -d --name smoke --env-file /tmp/smoke.env -p 127.0.0.1:3000:3000 \
  --cap-drop ALL --security-opt no-new-privileges:true "$IMG" >/dev/null

wait_health() {
  for i in $(seq 1 40); do
    code="$(curl -s -o /tmp/health.json -w '%{http_code}' --max-time 3 http://127.0.0.1:3000/api/health || true)"
    [ "$code" = 200 ] && return 0
    sleep 2
  done
  return 1
}
if wait_health && grep -q '"status":"ok"' /tmp/health.json; then ok "GET /api/health 200 $(cat /tmp/health.json)"; else bad "health check failed"; docker logs --tail 40 smoke; fi
running_uid="$(docker exec smoke id -u 2>&1)"
[ "$running_uid" = "1001" ] && ok "running process uid=$running_uid" || bad "running uid=$running_uid"
echo "--- startup log:"; docker logs --tail 15 smoke

docker restart smoke >/dev/null
if wait_health; then ok "healthy again after restart"; else bad "not healthy after restart"; docker logs --tail 40 smoke; fi
docker rm -f smoke >/dev/null 2>&1
exit $fail
