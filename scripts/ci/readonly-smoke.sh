#!/usr/bin/env bash
# F1 (Phase 9) — runs the STAGING image with a read-only root filesystem (same flags as docker-compose.staging.yml).
# CI-level check only: the container starts, /api/health answers, and the boot writes nothing under /app.
# It does NOT replace the runtime test on the VPS (real MongoDB, ISR, images, restart).
# Usage: readonly-smoke.sh <image>
set -uo pipefail
IMG="${1:?image}"
fail=0
ok()  { echo "OK   $*"; }
bad() { echo "FAIL $*"; echo "::error title=readonly-smoke::$*"; fail=1; }

cat > /tmp/ro.env <<ENV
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

docker rm -f ro-smoke >/dev/null 2>&1
docker run -d --name ro-smoke --env-file /tmp/ro.env -p 127.0.0.1:3101:3000 \
  --read-only --tmpfs /tmp:rw,noexec,nosuid,size=64m,uid=1001,gid=1001 \
  --cap-drop ALL --security-opt no-new-privileges:true "$IMG" >/dev/null

code=000
for _ in $(seq 1 40); do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:3101/api/health || true)"
  [ "$code" = 200 ] && break
  sleep 2
done
[ "$code" = 200 ] && ok "read-only container answers /api/health (200)" || bad "read-only container did not become healthy (last code $code)"

ro="$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' ro-smoke)"
[ "$ro" = true ] && ok "ReadonlyRootfs=true" || bad "ReadonlyRootfs=$ro"

diff_app="$(docker diff ro-smoke | grep -E ' /app' || true)"
echo "--- docker diff under /app after boot + health (informational):"
echo "${diff_app:-<none>}"
[ -z "$diff_app" ] && ok "nothing written under /app" || bad "writes under /app after boot"

errs="$(docker logs ro-smoke 2>&1 | grep -ciE 'EROFS|read-only file system|Failed to (write|update)' || true)"
[ "$errs" = 0 ] && ok "no EROFS / write errors in logs" || bad "$errs write-error lines in logs"

docker rm -f ro-smoke >/dev/null 2>&1
exit "$fail"
