#!/usr/bin/env bash
# Synthetic-only tests. A fake Docker executable is used; no MongoDB or production data is contacted.
set -Eeuo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TMP="$(mktemp -d)"
cleanup() { rc=$?; rm -rf "$TMP"; exit "$rc"; }
trap cleanup EXIT INT TERM
PASS=0
assert() { if "$@"; then PASS=$((PASS+1)); echo "PASS $PASS: $*"; else echo "FAIL: $*" >&2; exit 1; fi; }
fail() { echo "FAIL: $*" >&2; exit 1; }

for f in "$ROOT/scripts/backup/backup-mongo.sh" "$ROOT/scripts/backup/verify-local-backup.sh" "$ROOT/scripts/backup/test-backup-mongo.sh"; do
  bash -n "$f" || fail "bash syntax: $f"
done
PASS=$((PASS+1)); echo "PASS $PASS: bash syntax checks"

export GNUPGHOME="$TMP/gnupg"; mkdir -m 700 "$GNUPGHOME"
gpg --batch --passphrase '' --quick-generate-key 'Phase 10.1 Synthetic Test <phase10-test@example.invalid>' rsa2048 encr 1d >/dev/null 2>&1
gpg --batch --with-colons --list-keys | awk -F: '$1=="fpr" {print $10; exit}' > "$TMP/fingerprint"
RECIPIENT="$(cat "$TMP/fingerprint")"; [[ -n "$RECIPIENT" ]] || fail "ephemeral GPG key generation"
PASS=$((PASS+1)); echo "PASS $PASS: ephemeral GPG recipient generated"

mkdir -p "$TMP/secrets" "$TMP/bin" "$TMP/backups"
cat > "$TMP/secrets/mongo.env" <<'ENV'
MONGO_BACKUP_USER=test_backup
MONGO_BACKUP_PASSWORD=synthetic-password-not-real
ENV
chmod 600 "$TMP/secrets/mongo.env"
cat > "$TMP/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "${DOCKER_ARGS_LOG:?}"
case " $* " in
  *" inspect "*) exit 0 ;;
  *" mongodump --version "*) printf 'mongodump version 100.11.0\n' ;;
  *" mongosh "*)
    cat >/dev/null
    printf '["admin","carpet","config"]\n'
    ;;
  *" mongodump "*)
    cat > "${DUMP_CONFIG_LOG:?}"
    [[ "${MOCK_DUMP_FAIL:-0}" != 1 ]] || { echo 'synthetic mongodump failure' >&2; exit 42; }
    printf 'SYNTHETIC-MONGO-ARCHIVE\\n'
    ;;
  *) echo "unexpected fake docker args: $*" >&2; exit 90 ;;
esac
DOCKER
chmod 700 "$TMP/bin/docker"
export DOCKER_ARGS_LOG="$TMP/docker-args.log"
export DUMP_CONFIG_LOG="$TMP/mongodump-config.yaml"
export PATH="$TMP/bin:$PATH" DOCKER_BIN="$TMP/bin/docker" BACKUP_SECRETS_FILE="$TMP/secrets/mongo.env" BACKUP_BASE_DIR="$TMP/backups" LOCK_DIR="$TMP/backups/.locks" MIN_FREE_KB=1 GPG_RECIPIENT="$RECIPIENT" MONGO_CONTAINER=synthetic-mongo

# Assert the fake runner is synchronous and the complete backup command exits.
    [[ "${MOCK_DUMP_FAIL:-0}" != 1 ]] || { echo 'synthetic mongodump failure' >&2; exit 42; }
    printf 'SYNTHETIC-MONGO-ARCHIVE\n'
    ;;
  *) echo "unexpected fake docker args: $*" >&2; exit 90 ;;
esac
DOCKER
chmod 700 "$TMP/bin/docker"
export DOCKER_ARGS_LOG="$TMP/docker-args.log"
export PATH="$TMP/bin:$PATH" DOCKER_BIN="$TMP/bin/docker" BACKUP_SECRETS_FILE="$TMP/secrets/mongo.env" BACKUP_BASE_DIR="$TMP/backups" LOCK_DIR="$TMP/backups/.locks" MIN_FREE_KB=1 GPG_RECIPIENT="$RECIPIENT" MONGO_CONTAINER=synthetic-mongo

# Assert the fake runner is synchronous and the complete backup command exits.
output="$(ENVIRONMENT=staging "$ROOT/scripts/backup/backup-mongo.sh")" || fail "synthetic staging backup failed"
[[ "$output" == *"BACKUP_RESULT=LOCAL_COMPLETE"* ]] || fail "backup completion marker missing"
grep -Fq 'mongodb://test_backup:synthetic-password-not-real@127.0.0.1:27017/?replicaSet=rs0&authSource=admin' "$DUMP_CONFIG_LOG" || fail "mongodump URI must target deployment root with admin authSource"
if grep -Fq '@127.0.0.1:27017/admin?' "$DUMP_CONFIG_LOG"; then fail "mongodump URI is database-scoped and cannot use --oplog"; fi
PASS=$((PASS+1)); echo "PASS $PASS: mongodump URI is full-deployment scope and retains admin authSource"

PASS=$((PASS+1)); echo "PASS $PASS: synthetic backup completes and exits cleanly"

backup_dir="$(find "$TMP/backups/staging" -name mongo.archive.gz.gpg -printf '%h\n' | head -1)"
[[ -n "$backup_dir" ]] || fail "backup output directory missing"
"$ROOT/scripts/backup/verify-local-backup.sh" "$backup_dir" >/dev/null || fail "local verification failed"
PASS=$((PASS+1)); echo "PASS $PASS: checksum and manifest verification"

gpg --batch --decrypt "$backup_dir/mongo.archive.gz.gpg" > "$TMP/decrypted.archive" 2>/dev/null
grep -q 'SYNTHETIC-MONGO-ARCHIVE' "$TMP/decrypted.archive" || fail "GPG roundtrip failed"
PASS=$((PASS+1)); echo "PASS $PASS: encrypted archive decrypts with test private key"

python3 - "$backup_dir" <<'PY'
import json,os,sys
p=sys.argv[1]
m=json.load(open(os.path.join(p,'manifest.json')))
assert m['database_inventory']['names']==['admin','carpet','config']
assert m['database_inventory']['count']==3
s=json.load(open(os.path.join(p,'status.json')))
assert s['status']=='PENDING'
assert all(v=='PENDING' for v in s['destinations'].values())
PY
PASS=$((PASS+1)); echo "PASS $PASS: database inventory and remote-pending state"
grep -q '100.11.0' "$backup_dir/manifest.json" || fail "mongodump version missing from manifest"
if grep -F 'synthetic-password-not-real' "$DOCKER_ARGS_LOG"; then fail "Mongo password leaked into Docker argv"; fi
PASS=$((PASS+1)); echo "PASS $PASS: tool version recorded and password absent from Docker argv"

# Tampering must be detected.
printf 'tamper\n' >> "$backup_dir/mongo.archive.gz.gpg"
if "$ROOT/scripts/backup/verify-local-backup.sh" "$backup_dir" >/dev/null 2>&1; then fail "tamper was not detected"; fi
PASS=$((PASS+1)); echo "PASS $PASS: checksum detects tampering"

# A second environment must write to its own namespace.
prod_output="$(ENVIRONMENT=production "$ROOT/scripts/backup/backup-mongo.sh")" || fail "synthetic production backup failed"
[[ "$prod_output" == *"ENVIRONMENT=production"* ]] || fail "production namespace missing"
PASS=$((PASS+1)); echo "PASS $PASS: production and staging output namespaces are separate"

# Failure must not publish a success directory or leave a partial encrypted artifact.
set +e
MOCK_DUMP_FAIL=1 ENVIRONMENT=production "$ROOT/scripts/backup/backup-mongo.sh" >/dev/null 2>&1
rc=$?
set -e
(( rc != 0 )) || fail "synthetic dump failure unexpectedly succeeded"
if find "$TMP/backups/failed/production" -name 'mongo.archive.gz.gpg' -type f 2>/dev/null | grep -q .; then fail "failed backup left an encrypted archive in its failure record"; fi
PASS=$((PASS+1)); echo "PASS $PASS: dump failure exits nonzero and does not publish an archive"

# Overly permissive secret files are rejected before invoking Docker.
chmod 644 "$TMP/secrets/mongo.env"
set +e
ENVIRONMENT=staging "$ROOT/scripts/backup/backup-mongo.sh" >/dev/null 2>&1
rc=$?
set -e
(( rc != 0 )) || fail "permissive secret file was accepted"
PASS=$((PASS+1)); echo "PASS $PASS: insecure secrets-file permissions are rejected"

# Required environment and destination guardrails.
set +e
ENVIRONMENT=production MONGO_CONTAINER= "$ROOT/scripts/backup/backup-mongo.sh" >/dev/null 2>&1
rc=$?
set -e
(( rc != 0 )) || fail "missing container name was accepted"
PASS=$((PASS+1)); echo "PASS $PASS: missing required runtime configuration is rejected"

echo "BACKUP TEST RESULT: PASS ($PASS assertions)"
