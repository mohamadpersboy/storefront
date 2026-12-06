#!/usr/bin/env bash
# Playwright smoke against the REAL image + REAL MongoDB replica set.
# sms.ir and Zarinpal sandbox are mocked by e2e/support/mock-externals.cjs (test-only).
# Usage: e2e.sh <image>      (run from the repo root; main deps and e2e deps already installed)
set -uo pipefail
IMG="${1:?image}"
OUT=/tmp/e2e-out
DBURI="mongodb://127.0.0.1:27017/carpet_e2e_test?replicaSet=rs0"
rm -rf "$OUT"; mkdir -p "$OUT"; chmod 777 "$OUT"

bash scripts/ci/mongo-rs.sh || exit 1

APP_ENV="NEXT_PUBLIC_APP_URL=http://127.0.0.1:3000
NEXT_PUBLIC_NESHAN_API_KEY=e2e-dummy
MONGODB_URI=$DBURI
AUTH_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \\n')
OTP_HASH_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \\n')
FTP_HOST=e2e-dummy
FTP_PORT=21
FTP_USER=e2e-dummy
FTP_PASSWORD=e2e-dummy
FTP_ROOT_DIR=/e2e-dummy
FTP_PUBLIC_BASE_URL=https://media.example.invalid
SMS_IR_API_KEY=e2e-dummy
SMS_IR_LINE_NUMBER=e2e-dummy
SMS_IR_OTP_TEMPLATE_ID=1
ZARINPAL_MERCHANT_ID=11111111-1111-1111-1111-111111111111
ZARINPAL_MODE=sandbox"
printf '%s\\n' "$APP_ENV" > /tmp/e2e.env

echo "== seed (real Mongoose models)"
( set -a; . /tmp/e2e.env; set +a; npx vitest run -c vitest.e2e-seed.config.mts ) || { echo "::error title=e2e::seed failed"; exit 1; }

echo "== start the real image with the test-only mock preload"
docker rm -f e2e-app >/dev/null 2>&1
docker run -d --name e2e-app --network host --env-file /tmp/e2e.env -e PORT=3000 \\
  -e NODE_OPTIONS=--require=/mock/mock-externals.cjs -e E2E_OUT_DIR=/out \\
  -v "$PWD/e2e/support:/mock:ro" -v "$OUT:/out" "$IMG" >/dev/null
for i in $(seq 1 40); do [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:3000/api/health)" = 200 ] && break; sleep 2; done

echo "== playwright"
( cd e2e && E2E_OUT_DIR="$OUT" E2E_JSON=/tmp/e2e.json npx playwright test ); rc=$?
python3 scripts/ci/e2e-summary.py /tmp/e2e.json || rc=1

if [ "$rc" = 0 ]; then
  echo "== light load test (10 connections x 15 s per target, GET only)"
  ( cd e2e && E2E_OUT_DIR="$OUT" node load/load.mjs ) || rc=1
fi

if [ "$rc" != 0 ]; then
  docker logs --tail 60 e2e-app > /tmp/e2e-app.log 2>&1
  python3 - <<'PY'
t = open("/tmp/e2e-app.log", errors="replace").read()[-4500:]
for i in range(0, len(t), 1500):
    c = t[i:i + 1500].replace("%", "%25").replace("\\r", "%0D").replace("\\n", "%0A")
    print(f"::notice title=e2e app log {i // 1500}::{c}")
PY
fi
docker rm -f e2e-app >/dev/null 2>&1
exit $rc
