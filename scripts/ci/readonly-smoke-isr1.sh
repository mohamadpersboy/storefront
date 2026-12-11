#!/usr/bin/env bash
# Phase 9.7 — runs the isr1 STAGING image with the architecture-A mounts (same as the planned Staging test):
#   --read-only + tmpfs /tmp + tmpfs /app/.next/server/route-cache + writable volume at /app/.next/cache/images
# CI-level check only: the container starts, /api/health answers, no EROFS / write errors in logs.
# It does NOT prove ISR write behaviour, image optimizer behaviour or anything on the VPS (NOT TESTED there).
# Usage: readonly-smoke-isr1.sh <image>
set -uo pipefail
IMG="${1:?image}"
fail=0
ok()  { echo "OK   $*"; }
bad() { echo "FAIL $*"; echo "::error title=readonly-smoke-isr1::$*"; fail=1; }

cat > /tmp/ro1.env <<ENV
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

docker rm -f ro1-smoke >/dev/null 2>&1
docker volume rm -f ro1-smoke-images >/dev/null 2>&1
docker volume create ro1-smoke-images >/dev/null
# The fresh named volume is root-owned; chown it for uid 1001 (same job as app-cache-init in Compose).
docker run --rm -v ro1-smoke-images:/v --entrypoint chown --user 0:0 "$IMG" 1001:1001 /v >/dev/null 2>&1 \
  || docker run --rm -v ro1-smoke-images:/v --user 0:0 --entrypoint /bin/sh "$IMG" -c 'chown 1001:1001 /v' >/dev/null 2>&1 \
  || bad "could not chown the smoke volume"

docker run -d --name ro1-smoke --env-file /tmp/ro1.env -p 127.0.0.1:3102:3000 \
  --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,size=64m,uid=1001,gid=1001 \
  --tmpfs /app/.next/server/route-cache:rw,noexec,nosuid,size=32m,uid=1001,gid=1001,mode=0750 \
  -v ro1-smoke-images:/app/.next/cache/images \
  --cap-drop ALL --security-opt no-new-privileges:true "$IMG" >/dev/null

code=000
for _ in $(seq 1 40); do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:3102/api/health || true)"
  [ "$code" = 200 ] && break
  sleep 2
done
[ "$code" = 200 ] && ok "isr1 container answers /api/health (200)" || bad "isr1 container did not become healthy (last code $code)"

ro="$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' ro1-smoke)"
[ "$ro" = true ] && ok "ReadonlyRootfs=true" || bad "ReadonlyRootfs=$ro"

echo "--- docker diff under /app after boot + health (informational; tmpfs and volume paths are not in the diff):"
docker diff ro1-smoke | grep -E ' /app' || echo "<none>"

errs="$(docker logs ro1-smoke 2>&1 | grep -ciE 'EROFS|read-only file system|Failed to (write|update)' || true)"
[ "$errs" = 0 ] && ok "no EROFS / write errors in logs" || bad "$errs write-error lines in logs"

docker rm -f ro1-smoke >/dev/null 2>&1
docker volume rm -f ro1-smoke-images >/dev/null 2>&1
exit "$fail"
