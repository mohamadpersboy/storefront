#!/usr/bin/env bash
# Phase 6 — one-time + idempotent bootstrap INSIDE the running container: replica set rs0, root, least-privilege app role/user, backup user.
# Passwords travel only through stdin (never argv, never logs). Safe to re-run (re-syncs passwords/roles).
#   sudo bash scripts/vps/mongo-bootstrap.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
HERE="$(cd "$(dirname "$0")/../.." && pwd)"; DIR="${STOREFRONT_DIR:-/opt/storefront}"
CONTAINER="${MONGO_CONTAINER:-storefront-mongo}"; HOSTNAME_IN_RS="${MONGO_RS_HOST:-mongo:27017}"
set -a; . "$DIR/secrets/mongo.secrets.env"; set +a
echo "waiting for mongod in $CONTAINER ..."
for i in $(seq 1 60); do docker exec "$CONTAINER" mongosh --quiet --eval 'db.adminCommand({ping:1}).ok' 2>/dev/null | grep -q 1 && break; sleep 2; [ "$i" = 60 ] && { echo "mongod not answering" >&2; exit 1; }; done
python3 - "$HERE" "$HOSTNAME_IN_RS" <<'PY' | docker exec -i "$CONTAINER" mongosh --quiet --file /dev/stdin
import json, os, sys
here, rshost = sys.argv[1:3]
cfg = {"rsName": "rs0", "rsHost": rshost, "rootUser": os.environ["MONGO_ROOT_USER"], "rootPass": os.environ["MONGO_ROOT_PASSWORD"],
       "appDb": os.environ["MONGO_APP_DB"], "appUser": os.environ["MONGO_APP_USER"], "appPass": os.environ["MONGO_APP_PASSWORD"],
       "backupUser": os.environ["MONGO_BACKUP_USER"], "backupPass": os.environ["MONGO_BACKUP_PASSWORD"]}
print("const CFG = " + json.dumps(cfg) + ";")
print(open(os.path.join(here, "docker/mongo/bootstrap.js")).read())
PY
echo "waiting for the container to report healthy ..."
for i in $(seq 1 40); do [ "$(docker inspect -f '{{.State.Health.Status}}' "$CONTAINER")" = healthy ] && { echo "healthy"; exit 0; }; sleep 3; done
echo "container is not healthy after bootstrap" >&2; exit 1
