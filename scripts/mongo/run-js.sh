#!/usr/bin/env bash
# Run one of docker/mongo/*.js through mongosh with a generated prelude (CFG [+ SCHEMA/MANIFEST]), passwords only via stdin.
#   run-js.sh <tool.js> [--schema] [--manifest FILE]      (CFG key=value pairs come from the environment, see below)
# Runner: MONGOSH_CMD (default: docker exec -i storefront-mongo mongosh --quiet --nodb --file /dev/stdin)
# CFG env (MONGO_ + upper-case key): HOSTS RS ROOTUSER ROOTPASS APPDB APPUSER APPPASS BACKUPUSER BACKUPPASS READUSER READPASS DB CHECKDB SEEDDB MODE DOCSPERCOLLECTION RSHOST EXPECTEDCACHEGB EXPECTEDOPLOGMB TOKEN KEEPORDERS
set -euo pipefail
HERE="$(cd "$(dirname "$0")/../.." && pwd)"
tool="$1"; shift
use_schema=0; manifest=""
while [ $# -gt 0 ]; do case "$1" in --schema) use_schema=1;; --manifest) manifest="$2"; shift;; esac; shift; done
MONGOSH_CMD="${MONGOSH_CMD:-docker exec -i storefront-mongo mongosh --quiet --nodb --file /dev/stdin}"
python3 - "$use_schema" "$manifest" "$HERE" "$tool" <<'PY' | $MONGOSH_CMD
import json, os, sys
use_schema, manifest, here, tool = sys.argv[1:5]
keys = ["hosts","rs","rootUser","rootPass","appDb","appUser","appPass","backupUser","backupPass","readUser","readPass",
        "db","checkDb","seedDb","mode","docsPerCollection","rsHost","expectedCacheGb","expectedOplogMb","token","keepOrders"]
cfg = {k: os.environ.get("MONGO_" + k.upper()) for k in keys if os.environ.get("MONGO_" + k.upper()) is not None}
if "docsPerCollection" in cfg: cfg["docsPerCollection"] = int(cfg["docsPerCollection"])
out = ["const CFG = " + json.dumps(cfg) + ";"]
if use_schema == "1": out.append("const SCHEMA = " + open(os.path.join(here, "docker/mongo/schema-indexes.json")).read() + ";")
if manifest: out.append("const MANIFEST = " + open(manifest).read() + ";")
out.append(open(os.path.join(here, "docker/mongo/lib.js")).read())
out.append(open(os.path.join(here, "docker/mongo", tool)).read())
sys.stdout.write("\n".join(out) + "\n")
PY
