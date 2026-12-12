#!/usr/bin/env bash
# Phase 10.1: local encrypted full-replica-set MongoDB backup. No remote upload or scheduling.
set -Eeuo pipefail
umask 077

ENVIRONMENT="${ENVIRONMENT:-}"
case "$ENVIRONMENT" in production|staging) ;; *) echo "ERROR: ENVIRONMENT must be production or staging" >&2; exit 2;; esac

BACKUP_BASE_DIR="${BACKUP_BASE_DIR:-/opt/storefront/backups}"
SECRETS_FILE="${BACKUP_SECRETS_FILE:-}"
DOCKER_BIN="${DOCKER_BIN:-docker}"
GPG_BIN="${GPG_BIN:-gpg}"
PYTHON_BIN="${PYTHON_BIN:-python3}"
MONGO_CONTAINER="${MONGO_CONTAINER:-}"
GPG_RECIPIENT="${GPG_RECIPIENT:-}"
MIN_FREE_KB="${MIN_FREE_KB:-1048576}" # 1 GiB default safety reserve
LOCK_DIR="${LOCK_DIR:-$BACKUP_BASE_DIR/.locks}"

fail() { echo "ERROR: $*" >&2; exit 1; }
[[ -n "$MONGO_CONTAINER" ]] || fail "MONGO_CONTAINER is required"
[[ -n "$SECRETS_FILE" && -f "$SECRETS_FILE" ]] || fail "BACKUP_SECRETS_FILE must point to an existing secrets file"
[[ -n "$GPG_RECIPIENT" ]] || fail "GPG_RECIPIENT must be a public-key fingerprint or UID"
[[ "$MIN_FREE_KB" =~ ^[0-9]+$ ]] || fail "MIN_FREE_KB must be an integer"

mode="$(stat -c '%a' "$SECRETS_FILE")"
(( (8#$mode & 077) == 0 )) || fail "secrets file permissions are too broad (expected no group/other access)"
# shellcheck disable=SC1090
source "$SECRETS_FILE"
: "${MONGO_BACKUP_USER:?MONGO_BACKUP_USER missing from secrets file}"
: "${MONGO_BACKUP_PASSWORD:?MONGO_BACKUP_PASSWORD missing from secrets file}"
MONGO_HOSTS="${MONGO_HOSTS:-127.0.0.1:27017}"
MONGO_RS="${MONGO_RS:-rs0}"
export MONGO_BACKUP_USER MONGO_BACKUP_PASSWORD MONGO_HOSTS MONGO_RS

command -v "$DOCKER_BIN" >/dev/null 2>&1 || fail "docker executable not found"
command -v "$GPG_BIN" >/dev/null 2>&1 || fail "gpg executable not found"
command -v "$PYTHON_BIN" >/dev/null 2>&1 || fail "python3 executable not found"
"$DOCKER_BIN" inspect "$MONGO_CONTAINER" >/dev/null 2>&1 || fail "MongoDB container is not available: $MONGO_CONTAINER"
MONGODUMP_VERSION="$("$DOCKER_BIN" exec "$MONGO_CONTAINER" mongodump --version | head -n1)"
[[ -n "$MONGODUMP_VERSION" ]] || fail "could not determine mongodump version inside MongoDB container"
"$GPG_BIN" --batch --list-keys "$GPG_RECIPIENT" >/dev/null 2>&1 || fail "GPG public key not found for recipient"

mkdir -p "$BACKUP_BASE_DIR" "$LOCK_DIR"
chmod 700 "$BACKUP_BASE_DIR" "$LOCK_DIR"
exec 9>"$LOCK_DIR/$ENVIRONMENT.lock"
flock -n 9 || fail "another $ENVIRONMENT backup is already running"

available_kb="$(df -Pk "$BACKUP_BASE_DIR" | awk 'NR==2 {print $4}')"
[[ "$available_kb" =~ ^[0-9]+$ ]] || fail "could not determine available disk space"
(( available_kb >= MIN_FREE_KB )) || fail "free disk space below safety reserve (${available_kb}KB available, ${MIN_FREE_KB}KB required)"

BACKUP_ID="$(date -u +%Y%m%dT%H%M%SZ)-$(cat /proc/sys/kernel/random/uuid | cut -c1-8)"
WORK_DIR="$BACKUP_BASE_DIR/.work-$ENVIRONMENT-$BACKUP_ID"
FINAL_DIR="$BACKUP_BASE_DIR/$ENVIRONMENT/$(date -u +%Y/%m/%d)/$BACKUP_ID"
mkdir -m 700 -p "$WORK_DIR" "$(dirname "$FINAL_DIR")"
started_at="$(date -u +%FT%TZ)"
completed=0

write_status() {
  local status="$1" message="${2:-}" remote="${3:-PENDING}"
  "$PYTHON_BIN" - "$WORK_DIR/status.json" "$ENVIRONMENT" "$BACKUP_ID" "$status" "$started_at" "$(date -u +%FT%TZ)" "$message" "$remote" <<'PY'
import json,sys
p,env,bid,status,start,end,message,remote=sys.argv[1:]
with open(p,'w') as f:
 json.dump({'schema_version':1,'environment':env,'backup_id':bid,'status':status,'started_at_utc':start,'completed_at_utc':end,'message':message,'destinations':{'parspack_cloud_storage':'PENDING','google_drive':'PENDING'}},f,indent=2)
 f.write('\n')
PY
}
cleanup() {
  rc=$?
  if (( rc != 0 && completed == 0 )); then
    write_status FAILED "backup command failed (exit $rc)" || true
    rm -f "$WORK_DIR/mongo.archive.gz.gpg.partial" "$WORK_DIR/mongo.archive.gz.gpg" || true
    mkdir -p "$BACKUP_BASE_DIR/failed/$ENVIRONMENT"
    mv "$WORK_DIR" "$BACKUP_BASE_DIR/failed/$ENVIRONMENT/$BACKUP_ID" 2>/dev/null || rm -rf "$WORK_DIR"
  fi
  exit "$rc"
}
trap cleanup EXIT

# Inventory query is delivered to mongosh over stdin; credentials never appear in argv or logs.
"$PYTHON_BIN" - <<'PY' | "$DOCKER_BIN" exec -i "$MONGO_CONTAINER" mongosh --quiet --nodb --file /dev/stdin > "$WORK_DIR/databases.json"
import json,os,urllib.parse
user=urllib.parse.quote(os.environ['MONGO_BACKUP_USER'],safe='')
password=urllib.parse.quote(os.environ['MONGO_BACKUP_PASSWORD'],safe='')
hosts=os.environ['MONGO_HOSTS']; rs=os.environ['MONGO_RS']
uri=f"mongodb://{user}:{password}@{hosts}/admin?replicaSet={rs}&authSource=admin&serverSelectionTimeoutMS=8000"
print("const c = new Mongo("+json.dumps(uri)+");")
print("const r = c.getDB('admin').runCommand({listDatabases:1,nameOnly:true});")
print("if (r.ok !== 1) { throw new Error('listDatabases failed'); }")
print("print(JSON.stringify(r.databases.map(x => x.name).filter(x => x !== 'local').sort())); c.close();")
PY

"$PYTHON_BIN" - "$WORK_DIR/databases.json" <<'PY'
import json,sys
p=sys.argv[1]
raw=open(p).read().strip().splitlines()
# mongosh may emit startup noise; accept the last JSON array line only.
for line in reversed(raw):
 try:
  value=json.loads(line)
  if isinstance(value,list) and all(isinstance(x,str) for x in value):
   open(p,'w').write(json.dumps(value,indent=2)+'\n'); break
 except json.JSONDecodeError: pass
else: raise SystemExit('could not parse database inventory from mongosh')
PY

# mongodump --oplog is a full replica-set dump; do not add --db or --collection.
# YAML config is written inside the container's /tmp (tmpfs) and removed by the same shell.
set +e
"$PYTHON_BIN" - <<'PY' | "$DOCKER_BIN" exec -i "$MONGO_CONTAINER" sh -c 'set -eu; umask 077; cfg="/tmp/backup-mongo-$$.yaml"; trap '\''rm -f "$cfg"'\'' EXIT; cat > "$cfg"; mongodump --config "$cfg" --archive --gzip --oplog' | "$GPG_BIN" --batch --yes --trust-model always --encrypt --recipient "$GPG_RECIPIENT" --output "$WORK_DIR/mongo.archive.gz.gpg.partial"
import json,os,urllib.parse
user=urllib.parse.quote(os.environ['MONGO_BACKUP_USER'],safe='')
password=urllib.parse.quote(os.environ['MONGO_BACKUP_PASSWORD'],safe='')
hosts=os.environ['MONGO_HOSTS']; rs=os.environ['MONGO_RS']
# Keep the URI at the deployment root: a /database path makes mongodump scoped,
# which is incompatible with --oplog. Authentication still uses the admin database.
uri=f"mongodb://{user}:{password}@{hosts}/?replicaSet={rs}&authSource=admin&serverSelectionTimeoutMS=8000"
print('uri: '+json.dumps(uri))
PY
pipeline_rc=$?
set -e
(( pipeline_rc == 0 )) || fail "mongodump or GPG encryption failed (pipeline exit $pipeline_rc)"
[[ -s "$WORK_DIR/mongo.archive.gz.gpg.partial" ]] || fail "encrypted archive is empty"
mv "$WORK_DIR/mongo.archive.gz.gpg.partial" "$WORK_DIR/mongo.archive.gz.gpg"

"$PYTHON_BIN" - "$WORK_DIR" "$ENVIRONMENT" "$BACKUP_ID" "$MONGO_CONTAINER" "$MONGODUMP_VERSION" <<'PY'
import hashlib,json,os,sys
root,env,bid,container,tools_version=sys.argv[1:]
archive=os.path.join(root,'mongo.archive.gz.gpg')
h=hashlib.sha256()
with open(archive,'rb') as f:
 for block in iter(lambda:f.read(1024*1024),b''): h.update(block)
dbs=json.load(open(os.path.join(root,'databases.json')))
manifest={'schema_version':1,'backup_id':bid,'environment':env,'created_at_utc':__import__('datetime').datetime.now(__import__('datetime').timezone.utc).isoformat(),'source':{'mongo_container':container,'dump_method':'mongodump --archive --gzip --oplog','database_tools_version':tools_version},'database_inventory':{'count':len(dbs),'names':dbs,'local_excluded':True},'encryption':{'format':'OpenPGP','recipient':'configured-public-key','private_key_on_vps':False},'artifacts':[{'file':'mongo.archive.gz.gpg','size_bytes':os.path.getsize(archive),'sha256':h.hexdigest()}]}
with open(os.path.join(root,'manifest.json'),'w') as f: json.dump(manifest,f,indent=2); f.write('\n')
PY

write_status PENDING "local encrypted backup complete; remote upload not part of Phase 10.1"
(
  cd "$WORK_DIR"
  sha256sum mongo.archive.gz.gpg manifest.json databases.json status.json > SHA256SUMS
)
# Verify the exact local artifact before publishing it atomically.
(
  cd "$WORK_DIR"
  sha256sum -c SHA256SUMS >/dev/null
)
chmod 600 "$WORK_DIR"/*
mkdir -p "$(dirname "$FINAL_DIR")"
mv "$WORK_DIR" "$FINAL_DIR"
completed=1
trap - EXIT
printf 'BACKUP_RESULT=LOCAL_COMPLETE\nBACKUP_ID=%s\nENVIRONMENT=%s\nPATH=%s\nREMOTE_STATUS=PENDING\n' "$BACKUP_ID" "$ENVIRONMENT" "$FINAL_DIR"
