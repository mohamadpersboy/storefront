#!/usr/bin/env bash
# Phase 10.1: LOCAL encrypted full-replica-set MongoDB backup (GPG/OpenPGP).
# Scope: dump -> encrypt -> manifest/checksums -> local status. It does NOT upload, schedule,
# apply retention, or restore. Remote destinations stay PENDING; the overall status is never SUCCESS here.
set -Eeuo pipefail
umask 077

SCRIPT_VERSION="10.1.2"
# Approved recipient (public fingerprint, not a secret). The private key must never be on this host.
APPROVED_GPG_FINGERPRINT="43F38F65C7022C9AA187DCFCCFF200A452586EB0"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

fail() { echo "ERROR: $*" >&2; exit 1; }

# ---------------------------------------------------------------- configuration
ENVIRONMENT="${ENVIRONMENT:-}"
case "$ENVIRONMENT" in production|staging) ;; *) echo "ERROR: ENVIRONMENT must be production or staging" >&2; exit 2;; esac

BACKUP_BASE_DIR="${BACKUP_BASE_DIR:-/opt/storefront/backups}"
SECRETS_FILE="${BACKUP_SECRETS_FILE:-}"
DOCKER_BIN="${DOCKER_BIN:-docker}"
GPG_BIN="${GPG_BIN:-gpg}"
PYTHON_BIN="${PYTHON_BIN:-python3}"
MONGO_CONTAINER="${MONGO_CONTAINER:-}"
GPG_RECIPIENT="${GPG_RECIPIENT:-}"
GPG_EXPECTED_FINGERPRINT="${GPG_EXPECTED_FINGERPRINT:-$APPROVED_GPG_FINGERPRINT}"
MIN_FREE_KB="${MIN_FREE_KB:-1048576}" # 1 GiB safety reserve
LOCK_DIR="${LOCK_DIR:-$BACKUP_BASE_DIR/.locks}"
# Commands run INSIDE the MongoDB container (docker exec), so loopback is the container's own mongod.
# Replica-set discovery then uses the member names stored in the replica-set config.
MONGO_HOSTS="${MONGO_HOSTS:-127.0.0.1:27017}"
MONGO_RS="${MONGO_RS:-rs0}"

[[ "$BACKUP_BASE_DIR" == /* ]] || fail "BACKUP_BASE_DIR must be an absolute path"
[[ -n "$MONGO_CONTAINER" ]] || fail "MONGO_CONTAINER is required"
[[ "$MONGO_CONTAINER" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || fail "MONGO_CONTAINER has an invalid name"
# Cross-environment guard: a production run must never target the staging container and vice versa.
if [[ "$ENVIRONMENT" == production && "$MONGO_CONTAINER" == *staging* ]]; then fail "production backup refuses a staging container name"; fi
if [[ "$ENVIRONMENT" == staging && "$MONGO_CONTAINER" != *staging* ]]; then fail "staging backup requires a container name containing 'staging'"; fi
[[ -n "$SECRETS_FILE" && -f "$SECRETS_FILE" && ! -L "$SECRETS_FILE" ]] || fail "BACKUP_SECRETS_FILE must point to an existing regular secrets file"
[[ "$MIN_FREE_KB" =~ ^[0-9]+$ ]] && (( MIN_FREE_KB >= 1 )) || fail "MIN_FREE_KB must be a positive integer"
[[ "$MONGO_RS" =~ ^[A-Za-z0-9_-]+$ ]] || fail "MONGO_RS has an invalid replica-set name"
[[ "$MONGO_HOSTS" =~ ^[A-Za-z0-9._-]+:[0-9]{1,5}(,[A-Za-z0-9._-]+:[0-9]{1,5})*$ ]] || fail "MONGO_HOSTS must be host:port[,host:port...]"

# ---------------------------------------------------------------- GPG recipient (full fingerprint only)
is_fpr() { [[ "$1" =~ ^[0-9A-Fa-f]{40}$ ]]; }
[[ -n "$GPG_RECIPIENT" ]] || fail "GPG_RECIPIENT must be the full 40-hex-digit fingerprint of the approved public key"
is_fpr "$GPG_RECIPIENT" || fail "GPG_RECIPIENT must be a full 40-hex-digit fingerprint (UIDs and short key IDs are rejected)"
is_fpr "$GPG_EXPECTED_FINGERPRINT" || fail "GPG_EXPECTED_FINGERPRINT must be a full 40-hex-digit fingerprint"
RECIPIENT_FPR="$(printf '%s' "$GPG_RECIPIENT" | tr 'a-f' 'A-F')"
EXPECTED_FPR="$(printf '%s' "$GPG_EXPECTED_FINGERPRINT" | tr 'a-f' 'A-F')"
[[ "$RECIPIENT_FPR" == "$EXPECTED_FPR" ]] || fail "recipient fingerprint does not match the expected fingerprint"
if [[ "$EXPECTED_FPR" != "$APPROVED_GPG_FINGERPRINT" ]]; then
  echo "NOTE: expected fingerprint differs from the approved project fingerprint (test/override mode)" >&2
fi

command -v "$DOCKER_BIN" >/dev/null 2>&1 || fail "docker executable not found"
command -v "$GPG_BIN" >/dev/null 2>&1 || fail "gpg executable not found"
command -v "$PYTHON_BIN" >/dev/null 2>&1 || fail "python3 executable not found"

gpg_cmd() { "$GPG_BIN" --no-options --batch --no-tty "$@"; }

# The public key must exist, be the PRIMARY key with this exact fingerprint, and be usable for encryption.
GPG_COLONS="$(gpg_cmd --with-colons --fixed-list-mode --fingerprint --list-keys "$RECIPIENT_FPR" 2>/dev/null)" \
  || fail "GPG public key not found for the expected fingerprint"
ENC_KEYIDS="$(GPG_COLONS="$GPG_COLONS" "$PYTHON_BIN" - "$RECIPIENT_FPR" <<'PY'
import os, sys
fpr = sys.argv[1]
recs = [l.split(':') for l in os.environ['GPG_COLONS'].splitlines() if l]
pub = None; primary = None; subs = []; last = None
for r in recs:
    t = r[0]
    if t == 'pub' and pub is None: pub = r; last = 'pub'
    elif t == 'sub' and pub is not None: subs.append([r, None]); last = 'sub'
    elif t == 'fpr':
        if last == 'pub' and primary is None: primary = r[9]
        elif last == 'sub' and subs and subs[-1][1] is None: subs[-1][1] = r[9]
if pub is None: sys.exit('no public key record')
if primary != fpr: sys.exit('fingerprint is not the primary key fingerprint')
bad = set('idren')  # invalid, disabled, revoked, expired, not valid
if pub[1] in bad: sys.exit('primary key is unusable (validity %s)' % pub[1])
ids = []
if 'e' in pub[11]: ids.append(primary[-16:])
for s, f in subs:
    if 'e' in s[11] and s[1] not in bad and f: ids.append(f[-16:])
if not ids: sys.exit('no usable encryption key')
print('\n'.join(ids))
PY
)" || fail "GPG public key is not usable for encryption (revoked, expired, wrong fingerprint or no encryption key)"

# The VPS needs only the public key: refuse to run where a matching private key exists.
secret_listing="$(gpg_cmd --with-colons --list-secret-keys "$RECIPIENT_FPR" 2>/dev/null || true)"
if grep -q '^s' <<<"$secret_listing"; then
  [[ "${BACKUP_ALLOW_LOCAL_SECRET_KEY:-0}" == 1 ]] || fail "a private key for the recipient exists on this host; keep it off the backup host"
  PRIVATE_KEY_PRESENT=true
else
  PRIVATE_KEY_PRESENT=false
fi

# ---------------------------------------------------------------- secrets (parsed, never executed)
mode="$(stat -c '%a' "$SECRETS_FILE")"
(( (8#$mode & 077) == 0 )) || fail "secrets file permissions are too broad (expected no group/other access)"
[[ "$(stat -c '%u' "$SECRETS_FILE")" == "$(id -u)" ]] || fail "secrets file must be owned by the user running the backup"
read_secret() {
  local line val
  line="$(grep -E "^$1=" "$SECRETS_FILE" | tail -n 1 || true)"
  [[ -n "$line" ]] || return 1
  val="${line#*=}"
  if [[ "$val" =~ ^\"(.*)\"$ || "$val" =~ ^\'(.*)\'$ ]]; then val="${BASH_REMATCH[1]}"; fi
  [[ -n "$val" ]] || return 1
  printf '%s' "$val"
}
MONGO_BACKUP_USER="$(read_secret MONGO_BACKUP_USER)" || fail "MONGO_BACKUP_USER missing from secrets file"
MONGO_BACKUP_PASSWORD="$(read_secret MONGO_BACKUP_PASSWORD)" || fail "MONGO_BACKUP_PASSWORD missing from secrets file"
export MONGO_BACKUP_USER MONGO_BACKUP_PASSWORD MONGO_HOSTS MONGO_RS

# ---------------------------------------------------------------- container, lock, disk
"$DOCKER_BIN" inspect "$MONGO_CONTAINER" >/dev/null 2>&1 || fail "MongoDB container is not available: $MONGO_CONTAINER"
MONGODUMP_VERSION="$("$DOCKER_BIN" exec "$MONGO_CONTAINER" mongodump --version 2>/dev/null | head -n1 || true)"
[[ "$MONGODUMP_VERSION" == *mongodump* ]] || fail "could not determine mongodump version inside MongoDB container"

mkdir -p "$BACKUP_BASE_DIR" && chmod 700 "$BACKUP_BASE_DIR"
mkdir -p "$LOCK_DIR" && chmod 700 "$LOCK_DIR"
exec 9>"$LOCK_DIR/$ENVIRONMENT.lock"
flock -n 9 || fail "another $ENVIRONMENT backup is already running"

available_kb="$(df -Pk "$BACKUP_BASE_DIR" | awk 'NR==2 {print $4}')"
[[ "$available_kb" =~ ^[0-9]+$ ]] || fail "could not determine available disk space"
(( available_kb >= MIN_FREE_KB )) || fail "free disk space below safety reserve (${available_kb}KB available, ${MIN_FREE_KB}KB required)"

mkdir -p "$BACKUP_BASE_DIR/$ENVIRONMENT" "$BACKUP_BASE_DIR/failed/$ENVIRONMENT"
chmod 700 "$BACKUP_BASE_DIR/$ENVIRONMENT" "$BACKUP_BASE_DIR/failed" "$BACKUP_BASE_DIR/failed/$ENVIRONMENT"
[[ "$(stat -c %d "$BACKUP_BASE_DIR")" == "$(stat -c %d "$BACKUP_BASE_DIR/$ENVIRONMENT")" ]] \
  || fail "work and final directories are on different filesystems; atomic publish is impossible"

# ---------------------------------------------------------------- status handling
write_status() { # dir backup_id overall local_status result message started
  local dir="$1" bid="$2" overall="$3" localst="$4" result="$5" message="$6" started="$7"
  case "$overall" in PENDING|FAILED) ;; *) fail "internal error: this script must not write overall status $overall" ;; esac
  "$PYTHON_BIN" - "$dir/status.json" "$ENVIRONMENT" "$bid" "$overall" "$localst" "$result" "$message" "$started" <<'PY'
import datetime, json, os, sys
path, env, bid, overall, localst, result, message, started = sys.argv[1:]
now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
doc = {
  'schema_version': 2, 'environment': env, 'backup_id': bid,
  'status': overall,   # overall backup state: PENDING | PARTIAL | SUCCESS | FAILED (this script writes only PENDING/FAILED)
  'result': result,    # IN_PROGRESS | LOCAL_COMPLETE | LOCAL_FAILED
  'local': {'status': localst, 'message': message, 'completed_at_utc': None if localst == 'PENDING' else now},
  'started_at_utc': started or None, 'updated_at_utc': now,
  'destinations': {'parspack_cloud_storage': 'PENDING', 'google_drive': 'PENDING'},
}
tmp = path + '.tmp'
with open(tmp, 'w') as f:
    json.dump(doc, f, indent=2); f.write('\n'); f.flush(); os.fsync(f.fileno())
os.replace(tmp, path)  # atomic
PY
}

scrub_stream() { # stdin -> stdout with credentials masked
  MASK_PW="${MONGO_BACKUP_PASSWORD:-}" "$PYTHON_BIN" -c '
import os, re, sys, urllib.parse
pw = os.environ.get("MASK_PW", ""); data = sys.stdin.read()
for v in {pw, urllib.parse.quote(pw, safe=""), urllib.parse.quote_plus(pw)}:
    if v: data = data.replace(v, "***")
sys.stdout.write(re.sub(r"(mongodb(?:\+srv)?://)[^/@\s]*@", r"\1***@", data))'
}

# Recover runs killed without a chance to clean up (SIGKILL, power loss). The lock is held, so none is active.
recover_stale_work_dirs() {
  local d id
  shopt -s nullglob
  for d in "$BACKUP_BASE_DIR"/.work-"$ENVIRONMENT"-*; do
    [[ -d "$d" && ! -L "$d" ]] || continue
    id="${d##*/.work-"$ENVIRONMENT"-}"
    rm -f -- "$d/mongo.archive.gz.gpg.partial" "$d/mongo.archive.gz.gpg" "$d/.diag.raw" "$d/SHA256SUMS" "$d/manifest.json"
    write_status "$d" "$id" FAILED FAILED LOCAL_FAILED "recovered an interrupted run (process was killed before cleanup)" "" || true
    mv -- "$d" "$BACKUP_BASE_DIR/failed/$ENVIRONMENT/$id-interrupted" 2>/dev/null || true
  done
  shopt -u nullglob
}
recover_stale_work_dirs

BACKUP_ID="$(date -u +%Y%m%dT%H%M%SZ)-$(cut -c1-8 /proc/sys/kernel/random/uuid)"
WORK_DIR="$BACKUP_BASE_DIR/.work-$ENVIRONMENT-$BACKUP_ID"
FINAL_DIR="$BACKUP_BASE_DIR/$ENVIRONMENT/$(date -u +%Y/%m/%d)/$BACKUP_ID"
DIAG_RAW="$WORK_DIR/.diag.raw"
mkdir -m 700 "$WORK_DIR"
: > "$DIAG_RAW"
started_at="$(date -u +%FT%TZ)"
STAGE="inventory"
completed=0
bg_pid=""

kill_tree() {
  local p="$1" c
  command -v pgrep >/dev/null 2>&1 || return 0
  for c in $(pgrep -P "$p" 2>/dev/null || true); do kill_tree "$c"; kill -TERM "$c" 2>/dev/null || true; done
}

cleanup() {
  local rc=$?
  trap - EXIT INT TERM
  if (( rc != 0 && completed == 0 )) && [[ -d "$WORK_DIR" ]]; then
    local msg="local backup failed during stage '$STAGE' (exit $rc)"
    (( rc == 130 || rc == 143 )) && msg="local backup interrupted by signal during stage '$STAGE' (exit $rc)"
    # Never touch anything outside this run's own work directory: healthy backups are left alone.
    rm -f -- "$WORK_DIR/mongo.archive.gz.gpg.partial" "$WORK_DIR/mongo.archive.gz.gpg" "$WORK_DIR/SHA256SUMS" "$WORK_DIR/manifest.json" || true
    if [[ -s "$DIAG_RAW" ]]; then
      scrub_stream < "$DIAG_RAW" > "$WORK_DIR/diagnostics.log" 2>/dev/null || echo "diagnostics unavailable" > "$WORK_DIR/diagnostics.log"
      echo "--- diagnostics (credentials masked) ---" >&2
      tail -n 20 "$WORK_DIR/diagnostics.log" >&2 || true
    fi
    rm -f -- "$DIAG_RAW" || true
    write_status "$WORK_DIR" "$BACKUP_ID" FAILED FAILED LOCAL_FAILED "$msg" "$started_at" || true
    mv -- "$WORK_DIR" "$BACKUP_BASE_DIR/failed/$ENVIRONMENT/$BACKUP_ID" 2>/dev/null || rm -rf -- "$WORK_DIR"
    echo "ERROR: $msg" >&2
  fi
  exit "$rc"
}
on_signal() {
  local code="$1"
  trap - INT TERM
  if [[ -n "$bg_pid" ]]; then kill_tree "$bg_pid"; kill -TERM "$bg_pid" 2>/dev/null || true; wait "$bg_pid" 2>/dev/null || true; fi
  exit "$code"
}
trap cleanup EXIT
trap 'on_signal 130' INT
trap 'on_signal 143' TERM

write_status "$WORK_DIR" "$BACKUP_ID" PENDING PENDING IN_PROGRESS "local backup in progress" "$started_at"

# Run a step in the background and wait, so signals interrupt it immediately.
run_bg() {
  local rc=0
  "$@" & bg_pid=$!
  wait "$bg_pid" || rc=$?
  bg_pid=""
  return "$rc"
}

# ---------------------------------------------------------------- inventory (validates connection, auth and replica set)
inventory_step() {
  "$PYTHON_BIN" - <<'PY' 2>>"$DIAG_RAW" | "$DOCKER_BIN" exec -i "$MONGO_CONTAINER" mongosh --quiet --nodb --file /dev/stdin 2>>"$DIAG_RAW" > "$WORK_DIR/databases.json"
import json, os, urllib.parse
user = urllib.parse.quote(os.environ['MONGO_BACKUP_USER'], safe='')
password = urllib.parse.quote(os.environ['MONGO_BACKUP_PASSWORD'], safe='')
hosts = os.environ['MONGO_HOSTS']; rs = os.environ['MONGO_RS']
uri = f"mongodb://{user}:{password}@{hosts}/admin?replicaSet={rs}&authSource=admin&serverSelectionTimeoutMS=8000"
print("const c = new Mongo(" + json.dumps(uri) + ");")
print("const r = c.getDB('admin').runCommand({listDatabases:1,nameOnly:true});")
print("if (r.ok !== 1) { throw new Error('listDatabases failed'); }")
print("print(JSON.stringify(r.databases.map(x => x.name).filter(x => x !== 'local').sort())); c.close();")
PY
}
run_bg inventory_step || fail "database inventory failed (connection, authentication or replica-set check)"

"$PYTHON_BIN" - "$WORK_DIR/databases.json" <<'PY' || fail "could not parse database inventory from mongosh"
import json, sys
p = sys.argv[1]
for line in reversed(open(p).read().strip().splitlines()):
    try: value = json.loads(line)
    except json.JSONDecodeError: continue
    if isinstance(value, list) and value and all(isinstance(x, str) for x in value):
        open(p, 'w').write(json.dumps(value, indent=2) + '\n'); break
else:
    raise SystemExit('no database inventory found')
PY

# ---------------------------------------------------------------- dump + encrypt (plaintext is only ever in the pipe)
STAGE="dump-encrypt"
# mongodump --oplog is a FULL replica-set dump: never add --db or --collection. The URI stays at the
# deployment root (a /database path would scope the dump and break --oplog); auth uses the admin database.
# The YAML config (with the URI) exists only inside the container's /tmp and is removed by the same shell.
REMOTE_DUMP_SH='set -eu; umask 077; cfg="/tmp/backup-mongo-$$.yaml"; trap '\''rm -f "$cfg"'\'' EXIT; cat > "$cfg"; mongodump --config "$cfg" --archive --gzip --oplog'
dump_step() {
  "$PYTHON_BIN" - <<'PY' 2>>"$DIAG_RAW" | "$DOCKER_BIN" exec -i "$MONGO_CONTAINER" sh -c "$REMOTE_DUMP_SH" 2>>"$DIAG_RAW" | gpg_cmd --yes -z 0 --trust-model always --no-auto-key-locate --no-auto-key-retrieve --no-default-recipient --encrypt --recipient "$RECIPIENT_FPR" --output "$WORK_DIR/mongo.archive.gz.gpg.partial" 2>>"$DIAG_RAW"
import json, os, urllib.parse
user = urllib.parse.quote(os.environ['MONGO_BACKUP_USER'], safe='')
password = urllib.parse.quote(os.environ['MONGO_BACKUP_PASSWORD'], safe='')
hosts = os.environ['MONGO_HOSTS']; rs = os.environ['MONGO_RS']
print('uri: ' + json.dumps(f"mongodb://{user}:{password}@{hosts}/?replicaSet={rs}&authSource=admin&serverSelectionTimeoutMS=8000"))
PY
}
# --trust-model always is kept deliberately: identity is pinned by the verified FULL fingerprint above
# (plus revoked/expired checks); the web of trust would need an ownertrust edit on the host keyring.
run_bg dump_step || fail "mongodump or GPG encryption failed"
[[ -s "$WORK_DIR/mongo.archive.gz.gpg.partial" ]] || fail "encrypted archive is empty"

# The archive must be addressed to exactly one recipient: the verified key.
packets="$(head -c 65536 "$WORK_DIR/mongo.archive.gz.gpg.partial" | gpg_cmd --list-packets 2>/dev/null || true)"
packet_ids="$(printf '%s\n' "$packets" | sed -n 's/^:pubkey enc packet:.*keyid \([0-9A-Fa-f]\{16\}\).*/\1/p' | tr 'a-f' 'A-F')"
[[ "$(printf '%s\n' "$packet_ids" | grep -c .)" == 1 ]] || fail "encrypted archive must have exactly one recipient"
grep -qxF "$packet_ids" <<<"$ENC_KEYIDS" || fail "encrypted archive is not addressed to the verified key"
mv -- "$WORK_DIR/mongo.archive.gz.gpg.partial" "$WORK_DIR/mongo.archive.gz.gpg"
rm -f -- "$DIAG_RAW"

# ---------------------------------------------------------------- manifest, status, checksums
STAGE="manifest"
GIT_COMMIT="$(git -C "$SCRIPT_DIR" rev-parse HEAD 2>/dev/null || true)"
[[ "$GIT_COMMIT" =~ ^[0-9a-f]{40}$ ]] || GIT_COMMIT="unknown"
completed_at="$(date -u +%FT%TZ)"
"$PYTHON_BIN" - "$WORK_DIR" "$ENVIRONMENT" "$BACKUP_ID" "$MONGO_CONTAINER" "$MONGODUMP_VERSION" "$started_at" "$completed_at" \
  "$RECIPIENT_FPR" "$PRIVATE_KEY_PRESENT" "$SCRIPT_VERSION" "$GIT_COMMIT" <<'PY'
import hashlib, json, os, sys
root, env, bid, container, tools, started, completed, fpr, secret_present, sver, commit = sys.argv[1:]
archive = os.path.join(root, 'mongo.archive.gz.gpg')
h = hashlib.sha256()
with open(archive, 'rb') as f:
    for block in iter(lambda: f.read(1024 * 1024), b''): h.update(block)
dbs = json.load(open(os.path.join(root, 'databases.json')))
manifest = {
  'schema_version': 2, 'backup_id': bid, 'environment': env,
  'started_at_utc': started, 'completed_at_utc': completed,
  'script': {'name': 'backup-mongo.sh', 'version': sver, 'git_commit': commit},
  'source': {'mongo_container': container, 'dump_method': 'mongodump --archive --gzip --oplog', 'database_tools_version': tools},
  'database_inventory': {'count': len(dbs), 'names': dbs, 'local_excluded': True},
  'encryption': {'format': 'OpenPGP', 'status': 'ENCRYPTED', 'recipient_fingerprint': fpr,
                 'single_recipient_verified': True, 'private_key_present_on_host': secret_present == 'true'},
  'artifacts': [{'file': 'mongo.archive.gz.gpg', 'size_bytes': os.path.getsize(archive), 'sha256': h.hexdigest()}],
  'local_result': 'LOCAL_COMPLETE',
  'remote': {'parspack_cloud_storage': 'PENDING', 'google_drive': 'PENDING'},
}
with open(os.path.join(root, 'manifest.json'), 'w') as f:
    json.dump(manifest, f, indent=2); f.write('\n')
PY
# Local success is recorded as such; the OVERALL status stays PENDING until both remote destinations are verified.
write_status "$WORK_DIR" "$BACKUP_ID" PENDING SUCCESS LOCAL_COMPLETE "local encrypted backup complete; remote destinations pending (not part of Phase 10.1)" "$started_at"

STAGE="verify"
(
  cd "$WORK_DIR"
  sha256sum mongo.archive.gz.gpg manifest.json databases.json status.json > SHA256SUMS
  sha256sum -c SHA256SUMS >/dev/null
)
[[ -s "$WORK_DIR/SHA256SUMS" && -s "$WORK_DIR/manifest.json" && -s "$WORK_DIR/status.json" && -s "$WORK_DIR/databases.json" && -s "$WORK_DIR/mongo.archive.gz.gpg" ]] \
  || fail "a required artifact is missing or empty"

STAGE="publish"
chmod 600 "$WORK_DIR"/*
sync -f "$WORK_DIR" 2>/dev/null || sync
mkdir -p "$(dirname "$FINAL_DIR")"
[[ ! -e "$FINAL_DIR" ]] || fail "final backup directory already exists"
mv -- "$WORK_DIR" "$FINAL_DIR"
completed=1
trap - EXIT INT TERM
printf 'BACKUP_RESULT=LOCAL_COMPLETE\nBACKUP_ID=%s\nENVIRONMENT=%s\nBACKUP_DIR=%s\nLOCAL_STATUS=SUCCESS\nOVERALL_STATUS=PENDING\nREMOTE_STATUS=PENDING\n' "$BACKUP_ID" "$ENVIRONMENT" "$FINAL_DIR"
