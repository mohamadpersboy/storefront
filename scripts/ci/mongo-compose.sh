#!/usr/bin/env bash
# Phase 6 CI — brings up the REAL docker-compose.mongo.yml on a real Docker daemon and proves it end to end:
# setup scripts -> compose -> bootstrap -> hardening/persistence checks -> integration tests as the least-privilege
# app user -> migration rehearsal with a negative test. The same scripts are what the VPS runs.
# NOTE: GitHub runners reject `sudo -E`; every variable a root script needs is passed with `sudo env VAR=...`.
set -euo pipefail
cd "$(dirname "$0")/../.."
REPO="$PWD"; export STOREFRONT_DIR="${STOREFRONT_DIR:-${RUNNER_TEMP:-/tmp}/storefront}"
IMAGE_TAG="${MONGO_IMAGE:-mongo:8.0.4}"; IMAGE_TAG="${IMAGE_TAG#mongo:}"
BASE="-f $REPO/docker-compose.mongo.yml --env-file $STOREFRONT_DIR/mongo.compose.env"
CI="-f $REPO/docker-compose.mongo.yml -f $REPO/docker-compose.mongo.ci.yml --env-file $STOREFRONT_DIR/mongo.compose.env"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/null}"
step() { echo; echo "######## $*"; }
ALL_LOG="${RUNNER_TEMP:-/tmp}/mongo-compose-all.log"
exec > >(tee "$ALL_LOG") 2>&1
# On failure: surface the last lines as GitHub annotations (readable through the API, no log download needed).
annotate() { python3 - "$1" "$2" <<'PY'
import sys
title, path = sys.argv[1], sys.argv[2]
try: lines = open(path, errors="replace").read().splitlines()[-40:]
except Exception as e: lines = [str(e)]
msg = "\n".join(l[:300] for l in lines).replace("%", "%25").replace("\r", "").replace("\n", "%0A")
print("::error title=%s::%s" % (title, msg[:6000]))
PY
}
on_exit() {
  rc=$?
  if [ $rc -ne 0 ]; then
    sleep 1; annotate "mongo-compose: last output (exit $rc)" "$ALL_LOG"
    docker logs --tail 40 storefront-mongo > "$ALL_LOG.mongo" 2>&1 || true; annotate "mongo-compose: mongod container log" "$ALL_LOG.mongo"
  fi
  exit $rc
}
trap on_exit EXIT
wait_healthy() { for i in $(seq 1 60); do [ "$(docker inspect -f '{{.State.Health.Status}}' storefront-mongo 2>/dev/null)" = healthy ] && return 0; sleep 3; done; return 1; }

step "0. sizing formula fixtures + setup-script regression tests"; bash scripts/vps/test-mongo-sizing.sh; sudo bash scripts/vps/test-mongo-setup.sh
step "0b. preflight hardening tests (synthetic credentials) + registry fixture test"
bash scripts/vps/test-preflight-hardening.sh
bash scripts/vps/test-preflight-mirror.sh
step "0c. preflight on a REAL Docker host and the REAL Docker Hub registry: defaults first, then the opt-in checks"
BEFORE="$(docker ps -aq | wc -l) $(docker volume ls -q | wc -l) $(docker network ls -q | wc -l)"
echo "---- default run (no compose check, no layer download, no SSH probe) ----"
sudo bash scripts/vps/preflight.sh --mirror registry-1.docker.io --image-tag "$IMAGE_TAG"
echo "---- opt-in run (--compose-check --blob-test) ----"
sudo bash scripts/vps/preflight.sh --mirror registry-1.docker.io --image-tag "$IMAGE_TAG" --compose-check --blob-test --no-probe
AFTER="$(docker ps -aq | wc -l) $(docker volume ls -q | wc -l) $(docker network ls -q | wc -l)"
[ "$BEFORE" = "$AFTER" ] && echo "PASS  preflight changed nothing (containers/volumes/networks: $BEFORE -> $AFTER)" || { echo "FAIL  preflight changed docker state: $BEFORE -> $AFTER"; exit 1; }
sudo sh -c 'for f in /root/vps-preflight/preflight-*.txt; do [ "$(stat -c %a "$f")" = 600 ] || { echo "FAIL  report mode of $f"; exit 1; }; done; echo "PASS  every report is mode 0600 outside the repository"'
step "1. mongo-setup (secrets, keyfile, compose env)"
sudo env FORCE_CACHE_GB=0.5 MONGO_APP_DB=carpet_integration_test bash scripts/vps/mongo-setup.sh --dir "$STOREFRONT_DIR" --version "$IMAGE_TAG"
sudo stat -c '%a %u:%g %n' "$STOREFRONT_DIR/secrets/mongo-keyfile"
step "2. the production compose file publishes NO ports and the network is internal"
docker compose $BASE config --format json | python3 -c "
import json,sys
c=json.load(sys.stdin); m=c['services']['mongo']
assert not m.get('ports'), 'ports must not be published: %r' % m.get('ports')
assert c['networks']['db'].get('internal') is True, 'db network must be internal'
print('config OK: no ports, internal network, image', m['image'])"
step "3. up (production topology) + bootstrap"
docker compose $BASE up -d
sudo env STOREFRONT_DIR="$STOREFRONT_DIR" bash scripts/vps/mongo-bootstrap.sh
step "4. verify (hardening, runtime facts, access, transactions) + persistence (stop/start, SIGKILL, re-create)"
sudo env STOREFRONT_DIR="$STOREFRONT_DIR" COMPOSE_ARGS="$BASE" bash scripts/vps/mongo-verify.sh --persistence
step "5. switch to the CI override (loopback publish only for the runner) — same volume, so this also re-proves persistence"
docker compose $CI up -d --force-recreate mongo; wait_healthy
grep -q ' mongo$' /etc/hosts || echo "127.0.0.1 mongo" | sudo tee -a /etc/hosts >/dev/null
APP_PW="$(sudo sed -n 's/^MONGO_APP_PASSWORD=//p' "$STOREFRONT_DIR/secrets/mongo.secrets.env")"; ROOT_PW="$(sudo sed -n 's/^MONGO_ROOT_PASSWORD=//p' "$STOREFRONT_DIR/secrets/mongo.secrets.env")"
echo "::add-mask::$APP_PW"; echo "::add-mask::$ROOT_PW"
export MONGODB_URI="mongodb://storefront_app:${APP_PW}@127.0.0.1:27017/carpet_integration_test?replicaSet=rs0&authSource=admin"
export CART_INTEGRATION_MONGODB_URI="$MONGODB_URI" ZARINPAL_MODE=sandbox
export INTEGRATION_STATS_URI="mongodb://mongo_root:${ROOT_PW}@127.0.0.1:27017/admin?replicaSet=rs0&authSource=admin"
step "6. ALL integration tests as the LEAST-PRIVILEGE app user (storefront_app) on auth + keyfile + rs0"
npm run test:integration -- --reporter=default
npx vitest run src/lib/cart/get-or-create-cart.integration.test.ts
step "7. crash lock measurement (kill -9 in the middle of a transaction)"
node scripts/mongo/lock-measure.mjs | tee /tmp/lock-measure.txt
step "8. migration rehearsal: synthetic data -> dump (backup user) -> restore -> verify -> negative test"
docker compose $BASE up -d --force-recreate mongo; wait_healthy
sudo env STOREFRONT_DIR="$STOREFRONT_DIR" REHEARSAL=1 SEED=1 NEGATIVE_TEST=1 DOCS=25 OUT_DIR="$RUNNER_TEMP/rehearsal-out" MONGO_SECRETS_ENV="$STOREFRONT_DIR/secrets/mongo.secrets.env" bash scripts/mongo/rehearse.sh | tee /tmp/rehearsal.txt
{ echo "### Mongo compose rehearsal"; echo '```'; grep -E "^rehearsal|manifest:|dump:|restore:|SUMMARY|RESULT|NEGATIVE|REHEARSAL" /tmp/rehearsal.txt; cat /tmp/lock-measure.txt; echo '```'; } >> "$SUMMARY"
echo; echo "mongo-compose: ALL STEPS PASSED"
# Evidence as an annotation (notice), readable through the API even when the run is green.
sleep 1; python3 - "$ALL_LOG" <<'PY'
import re, sys
lines = open(sys.argv[1], errors="replace").read().splitlines()
keep = re.compile(r"^INFO  (mongod version|image|volume)|^PASS  (WiredTiger|oplog|authorization|keyFile|replSet|rs |hello|data survives|after a crash|no published|docker network|container is attached|27017|runs as|read-only|memory limit|all capabilities)|RESULT:|SUMMARY|lock-measure|^manifest:|^dump:|^restore:|NEGATIVE|^DIFF|Tests +\d|Test Files|collections=|anonymous pull authorization|docker-content-digest|linux/amd64 image|http=206|speed=|CONFLICT|ok: no|exit=0|LiveRestore|preflight changed|PASS  (401|anonymous|manifest|linux/amd64|largest|range|[0-9]+\\.|[a-z0-9]+\\. )|PASS  every report|skipped \\(default\\)|\[seed\]|^OK   .*unique indexes|WalletTransaction\.idempotencyKey|content_checksums|REHEARSAL RESULT")
out = [l[:240] for l in lines if keep.search(l)]
msg = "\n".join(out[-60:]).replace("%", "%25").replace("\n", "%0A")
print("::notice title=mongo-compose evidence::%s" % msg[:9000])
PY
