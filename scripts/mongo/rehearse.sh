#!/usr/bin/env bash
# Phase 6 — reusable migration rehearsal: seed (optional) -> pre-checks -> manifest -> mongodump -> mongorestore -> verify.
# NON-PRODUCTION ONLY. Hard guards below refuse Atlas / SRV URIs and any database not named *_rehearsal_src / *_rehearsal_dst.
#
# Usage (on the VPS, against the compose Mongo; secrets are read from the secrets env file):
#   sudo REHEARSAL=1 SEED=1 bash scripts/mongo/rehearse.sh
# Optional: NEGATIVE_TEST=1 (damage the restored copy and prove the check notices), DOCS=25, OUT_DIR=./rehearsal-out
#
# Environment (defaults work for the compose setup):
#   MONGO_SECRETS_ENV  file with MONGO_ROOT_PASSWORD / MONGO_BACKUP_PASSWORD   (default /opt/storefront/secrets/mongo.secrets.env)
#   MONGO_EXEC_PREFIX  how to reach the tools   (default: docker exec -i storefront-mongo ; use "" to run local binaries)
#   MONGOSH_CMD        mongosh runner for run-js.sh
#   MONGO_HOSTS MONGO_RS MONGO_ROOT_USER MONGO_BACKUP_USER   connection facts (default mongo:27017 rs0 mongo_root storefront_backup)
set -euo pipefail
HERE="$(cd "$(dirname "$0")/../.." && pwd)"
RJ="$HERE/scripts/mongo/run-js.sh"

[ "${REHEARSAL:-}" = "1" ] || { echo "REFUSED: set REHEARSAL=1 (this script is for non-production data only)" >&2; exit 2; }
SRC_DB="${SRC_DB:-carpet_rehearsal_src}"; DST_DB="${DST_DB:-carpet_rehearsal_dst}"
[[ "$SRC_DB" == *_rehearsal_src ]] || { echo "REFUSED: SRC_DB must end with _rehearsal_src" >&2; exit 2; }
[[ "$DST_DB" == *_rehearsal_dst ]] || { echo "REFUSED: DST_DB must end with _rehearsal_dst" >&2; exit 2; }
HOSTS="${MONGO_HOSTS:-mongo:27017}"
if [[ "$HOSTS" == *mongodb.net* || "$HOSTS" == *mongodb+srv* || "$HOSTS" == *.mongodb.* || "$HOSTS" == *atlas* ]]; then
  echo "REFUSED: Atlas / SRV hosts are never allowed here (no dumps of live data)" >&2; exit 2; fi

SECRETS_ENV="${MONGO_SECRETS_ENV:-/opt/storefront/secrets/mongo.secrets.env}"
if [ -z "${MONGO_ROOT_PASSWORD:-}" ] && [ -r "$SECRETS_ENV" ]; then set -a; . "$SECRETS_ENV"; set +a; fi
: "${MONGO_ROOT_PASSWORD:?missing root password}"; : "${MONGO_BACKUP_PASSWORD:?missing backup password}"
ROOT_USER="${MONGO_ROOT_USER:-mongo_root}"; BACKUP_USER="${MONGO_BACKUP_USER:-storefront_backup}"; RS="${MONGO_RS:-rs0}"
PREFIX="${MONGO_EXEC_PREFIX-docker exec -i storefront-mongo}"
OUT="${OUT_DIR:-$HERE/rehearsal-out}"; mkdir -p "$OUT"; chmod 700 "$OUT"
TS="$(date -u +%Y%m%dT%H%M%SZ)"; ARCHIVE="$OUT/rehearsal-$TS.archive.gz"; MANIFEST="$OUT/manifest-$TS.json"; REPORT="$OUT/report-$TS.txt"
exec > >(tee "$REPORT") 2>&1

export MONGO_HOSTS="$HOSTS" MONGO_RS="$RS" MONGO_ROOTUSER="$ROOT_USER" MONGO_ROOTPASS="$MONGO_ROOT_PASSWORD" \
       MONGO_READUSER="$BACKUP_USER" MONGO_READPASS="$MONGO_BACKUP_PASSWORD" MONGO_DOCSPERCOLLECTION="${DOCS:-25}"
now() { date +%s.%N; }; el() { awk -v a="$1" -v b="$(now)" 'BEGIN{printf "%.1fs", b-a}'; }
step() { echo; echo "### $*"; }

# credentials for mongodump/mongorestore go into a 0600 file on the (tmpfs) /tmp of the target, never into argv
put_cfg() { printf 'uri: "mongodb://%s:%s@%s/?authSource=admin&replicaSet=%s"\n' "$1" "$2" "$HOSTS" "$RS" | $PREFIX sh -c 'umask 077; cat > /tmp/rehearse-cfg.yml'; }
rm_cfg()  { $PREFIX sh -c 'rm -f /tmp/rehearse-cfg.yml' || true; }
trap rm_cfg EXIT
# Convert common termination signals into a normal exit so the EXIT trap removes the tmpfs credential file.
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

echo "rehearsal $TS  src=$SRC_DB dst=$DST_DB hosts=$HOSTS"; T0=$(now)

if [ "${SEED:-0}" = "1" ]; then
  step "1. seed synthetic dataset into $SRC_DB"; t=$(now)
  MONGO_SEEDDB="$SRC_DB" bash "$RJ" seed-synthetic.js --schema; echo "(seed took $(el $t))"
fi

step "2. pre-checks on the SOURCE: indexes + unique-index duplicates"
MONGO_CHECKDB="$SRC_DB" MONGO_MODE=both bash "$RJ" check-indexes.js --schema

step "3. manifest of the SOURCE (read-only backup user)"
MONGO_DB="$SRC_DB" MONGO_MODE=manifest bash "$RJ" migrate-manifest.js | grep '^MANIFEST_JSON:' | sed 's/^MANIFEST_JSON://' > "$MANIFEST"
python3 - "$MANIFEST" <<'PY'
import json,sys
m=json.load(open(sys.argv[1])); c=m["collections"]
print("manifest: %d collections, %d documents, %d content checksums" % (len(c), sum(v["count"] for v in c.values()), sum(1 for v in c.values() if "contentSha256" in v)))
PY

step "4. mongodump (backup user, gzip archive)"; t=$(now)
put_cfg "$BACKUP_USER" "$MONGO_BACKUP_PASSWORD"
$PREFIX mongodump --config /tmp/rehearse-cfg.yml --archive --gzip --db "$SRC_DB" > "$ARCHIVE" 2> "$OUT/dump-$TS.log" || { tail -5 "$OUT/dump-$TS.log"; exit 1; }
rm_cfg; echo "dump: $(du -h "$ARCHIVE" | cut -f1) in $(el $t)"; DUMP_T=$(el $t)

step "5. mongorestore into $DST_DB (root; --drop makes it repeatable)"; t=$(now)
put_cfg "$ROOT_USER" "$MONGO_ROOT_PASSWORD"
$PREFIX mongorestore --config /tmp/rehearse-cfg.yml --archive --gzip --drop --nsFrom "$SRC_DB.*" --nsTo "$DST_DB.*" < "$ARCHIVE" > "$OUT/restore-$TS.log" 2>&1 || { tail -8 "$OUT/restore-$TS.log"; exit 1; }
rm_cfg; grep -E "documents? restored|failures" "$OUT/restore-$TS.log" | tail -2; echo "restore: $(el $t)"; REST_T=$(el $t)

step "6. verify the RESTORED copy against the source manifest (counts, indexes, samples, full-content sha256)"
MONGO_DB="$DST_DB" MONGO_MODE=check bash "$RJ" migrate-manifest.js --manifest "$MANIFEST"

step "7. index check on the restored copy"
MONGO_CHECKDB="$DST_DB" MONGO_MODE=indexes bash "$RJ" check-indexes.js --schema

if [ "${NEGATIVE_TEST:-0}" = "1" ]; then
  step "8. NEGATIVE TEST: damage the restored copy; the check MUST now fail (proves the check is not vacuous)"
  MONGO_DB="$DST_DB" bash "$RJ" damage-copy.js
  if MONGO_DB="$DST_DB" MONGO_MODE=check bash "$RJ" migrate-manifest.js --manifest "$MANIFEST" > "$OUT/neg-$TS.log" 2>&1; then
    echo "NEGATIVE TEST FAILED: the check did NOT notice the damage"; exit 1
  else grep -E "^DIFF|RESULT" "$OUT/neg-$TS.log" | head -6; echo "NEGATIVE TEST PASSED: damage detected"; fi
fi

echo; echo "### SUMMARY  total=$(el "$T0")  dump=$DUMP_T  restore=$REST_T  archive=$ARCHIVE  manifest=$MANIFEST  report=$REPORT"
echo "REHEARSAL RESULT: SUCCESS"
