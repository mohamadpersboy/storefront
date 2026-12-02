#!/usr/bin/env bash
# Phase 6 — hardening + behaviour report for the compose MongoDB. Prints PASS/FAIL per check; exit 1 if any FAIL.
#   sudo bash scripts/vps/mongo-verify.sh                 # non-disruptive
#   sudo bash scripts/vps/mongo-verify.sh --persistence   # also restarts ONLY the mongo container (stop/start, kill, recreate)
# A VPS reboot / docker daemon restart is NOT done here (it would also restart the production app): do it in a maintenance window.
set -uo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
HERE="$(cd "$(dirname "$0")/../.." && pwd)"; DIR="${STOREFRONT_DIR:-/opt/storefront}"; C="${MONGO_CONTAINER:-storefront-mongo}"
COMPOSE_ARGS="${COMPOSE_ARGS:--f $HERE/docker-compose.mongo.yml --env-file $DIR/mongo.compose.env}"
PERSIST=0; [ "${1:-}" = "--persistence" ] && PERSIST=1
set -a; . "$DIR/secrets/mongo.secrets.env"; . "$DIR/mongo.compose.env"; set +a
failed=0
pass() { echo "PASS  $*"; }; fail() { failed=$((failed+1)); echo "FAIL  $*"; }
chk() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then pass "$name"; else fail "$name"; fi; }
insp() { docker inspect -f "$1" "$C" 2>/dev/null; }
healthy() { [ "$(insp '{{.State.Health.Status}}')" = healthy ]; }
wait_healthy() { for i in $(seq 1 "${1:-60}"); do healthy && return 0; sleep 3; done; return 1; }

echo "== container & image =="
echo "INFO  image: $(insp '{{.Config.Image}}')   started: $(insp '{{.State.StartedAt}}')"
chk "container is running and healthy (PRIMARY of rs0)" healthy
[[ "$(insp '{{.Config.Image}}')" == *@sha256:* ]] && pass "image is pinned by digest" || echo "WARN  image is pinned by tag only (run: sudo bash scripts/vps/mongo-setup.sh --pin-digest)"
echo "== network exposure =="
chk "no published ports on the container (HostConfig.PortBindings empty)" test -z "$(insp '{{range $p,$b := .HostConfig.PortBindings}}{{$p}} {{end}}')"
chk "no host port bindings in NetworkSettings" test -z "$(insp '{{range $p,$b := .NetworkSettings.Ports}}{{if $b}}{{$p}} {{end}}{{end}}')"
chk "docker network storefront_db is internal (no outbound internet, no publishing)" test "$(docker network inspect storefront_db -f '{{.Internal}}' 2>/dev/null)" = true
chk "container is attached ONLY to storefront_db" test "$(insp '{{range $n,$v := .NetworkSettings.Networks}}{{$n}} {{end}}' | xargs)" = storefront_db
if command -v ss >/dev/null; then
  echo "INFO  listeners on :27017 (any of them that is not 127.0.0.1 is a finding):"; ss -ltnpH 'sport = :27017' | sed 's/^/        /'
  chk "no docker-proxy / public listener for 27017" bash -c "! ss -ltnpH 'sport = :27017' | grep -qE 'docker-proxy|0\.0\.0\.0:27017|\[::\]:27017|\*:27017'"
fi
PUBIP="$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -1)"
if [ -n "$PUBIP" ]; then chk "27017 is NOT reachable on the machine's own address $PUBIP" bash -c "! timeout 3 bash -c '</dev/tcp/$PUBIP/27017'"; fi
echo "== container hardening =="
chk "runs as 999:999 (not root)" test "$(insp '{{.Config.User}}')" = 999:999
chk "not privileged" test "$(insp '{{.HostConfig.Privileged}}')" = false
chk "all capabilities dropped" bash -c "docker inspect -f '{{.HostConfig.CapDrop}}' $C | grep -q ALL"
chk "no-new-privileges" bash -c "docker inspect -f '{{.HostConfig.SecurityOpt}}' $C | grep -q no-new-privileges"
chk "read-only root filesystem" test "$(insp '{{.HostConfig.ReadonlyRootfs}}')" = true
chk "memory limit is set ($(insp '{{.HostConfig.Memory}}') bytes)" test "$(insp '{{.HostConfig.Memory}}')" -gt 0
chk "restart policy is unless-stopped" test "$(insp '{{.HostConfig.RestartPolicy.Name}}')" = unless-stopped
chk "data volume is a named volume storefront_mongo_data" bash -c "docker inspect -f '{{range .Mounts}}{{.Name}} {{end}}' $C | grep -q storefront_mongo_data"
echo "INFO  volume mountpoint: $(docker volume inspect storefront_mongo_data -f '{{.Mountpoint}}' 2>/dev/null)"
echo "== secrets on disk =="
chk "keyfile is 400 owned by 999:999" test "$(stat -c '%a %u:%g' "$DIR/secrets/mongo-keyfile")" = "400 999:999"
chk "secrets dir is 700 root" test "$(stat -c '%a %U' "$DIR/secrets")" = "700 root"
chk "secrets env is 600 root" test "$(stat -c '%a %U' "$DIR/secrets/mongo.secrets.env")" = "600 root"
chk "no password appears in the container environment" bash -c "! docker inspect -f '{{.Config.Env}}' $C | grep -qiE 'password|PWD='"
chk "no password appears in the container command line" bash -c "! docker inspect -f '{{.Config.Cmd}} {{.Args}}' $C | grep -qiF \"$MONGO_ROOT_PASSWORD\""
chk "compose file has no secrets or ports" bash -c "! grep -qE '^[[:space:]]*ports:|PASSWORD' $HERE/docker-compose.mongo.yml"

export MONGOSH_CMD="docker exec -i $C mongosh --quiet --nodb --file /dev/stdin"
export MONGO_HOSTS="${MONGO_RS_HOST:-mongo:27017}" MONGO_RS=rs0 MONGO_RSHOST="${MONGO_RS_HOST:-mongo:27017}" \
  MONGO_ROOTUSER="$MONGO_ROOT_USER" MONGO_ROOTPASS="$MONGO_ROOT_PASSWORD" MONGO_APPDB="$MONGO_APP_DB" \
  MONGO_APPUSER="$MONGO_APP_USER" MONGO_APPPASS="$MONGO_APP_PASSWORD" MONGO_BACKUPUSER="$MONGO_BACKUP_USER" MONGO_BACKUPPASS="$MONGO_BACKUP_PASSWORD" \
  MONGO_EXPECTEDCACHEGB="$MONGO_WT_CACHE_GB" MONGO_EXPECTEDOPLOGMB="${MONGO_OPLOG_MB:-1024}"
echo "== runtime facts =="; bash "$HERE/scripts/mongo/run-js.sh" runtime-facts.js || failed=$((failed+1))
echo "== access and transactions =="; bash "$HERE/scripts/mongo/run-js.sh" verify-access.js || failed=$((failed+1))

if [ "$PERSIST" = 1 ]; then
  echo "== persistence (restarts ONLY $C; nothing is connected to it yet) =="
  export MONGO_TOKEN="$(openssl rand -hex 12)"
  MONGO_MODE=write bash "$HERE/scripts/mongo/run-js.sh" marker.js | sed 's/^/INFO  /'
  readm() { MONGO_MODE=read bash "$HERE/scripts/mongo/run-js.sh" marker.js 2>&1 | grep -q 'MARKER present'; }
  docker restart "$C" >/dev/null; wait_healthy && readm && pass "data survives docker restart" || fail "data after docker restart"
  docker stop -t 60 "$C" >/dev/null; docker start "$C" >/dev/null; wait_healthy && readm && pass "data survives clean stop/start (replica set re-elects itself, no re-initiate)" || fail "data after stop/start"
  # A real crash (OOM kill, segfault) is NOT a "manual stop", so the restart policy applies. `docker kill` IS treated as manual
  # by Docker (policy ignored), so the crash is simulated by SIGKILL-ing the container's init process from the host.
  PID="$(insp '{{.State.Pid}}')"; BEFORE="$(insp '{{.State.StartedAt}}')"
  kill -9 "$PID"; sleep 5
  if wait_healthy 40 && readm && [ "$(insp '{{.State.StartedAt}}')" != "$BEFORE" ]; then pass "after a crash (SIGKILL of mongod from the host) Docker restarted it on its own (unless-stopped), replica set healthy again, data survived"; else fail "crash recovery (not restarted or data lost)"; fi
  # shellcheck disable=SC2086
  docker compose $COMPOSE_ARGS up -d --force-recreate mongo >/dev/null 2>&1; wait_healthy 40 && readm && pass "data survives container re-creation (volume is separate from the container)" || fail "data after re-creation"
  echo "NOTE  a full VPS reboot / docker daemon restart was NOT performed (it would also restart the production app)."
fi
echo; [ "$failed" = 0 ] && echo "RESULT: ALL CHECKS PASSED" || echo "RESULT: $failed CHECK(S) FAILED"; exit "$([ "$failed" = 0 ] && echo 0 || echo 1)"
