#!/usr/bin/env bash
# Phase 10.1 synthetic tests. A fake Docker executable and ephemeral GPG keys are used.
# No MongoDB, no VPS, no real credentials and no real data are touched.
set -Eeuo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="$ROOT/scripts/backup/backup-mongo.sh"
VERIFY="$ROOT/scripts/backup/verify-local-backup.sh"
TMP="$(mktemp -d)"
cleanup() { rc=$?; jobs -p | xargs -r kill 2>/dev/null || true; rm -rf "$TMP"; exit "$rc"; }
trap cleanup EXIT INT TERM
PASS=0
t() { PASS=$((PASS+1)); echo "PASS $PASS: $*"; }
die() {
  echo "FAIL: $*" >&2
  if [[ -f "$TMP/err" ]]; then echo "--- last stderr ---" >&2; tail -n 15 "$TMP/err" >&2; fi
  if [[ -f "$TMP/int.err" ]]; then echo "--- interrupt-run stderr ---" >&2; tail -n 15 "$TMP/int.err" >&2; fi
  exit 1
}
PW='synthetic-password-not-real'

# ---------------------------------------------------------------- static checks
for f in "$SCRIPT" "$VERIFY" "$ROOT/scripts/backup/test-backup-mongo.sh"; do bash -n "$f" || die "bash syntax: $f"; done
t "bash syntax checks"
if command -v shellcheck >/dev/null 2>&1; then
  shellcheck -S warning "$SCRIPT" "$VERIFY" "$ROOT/scripts/backup/test-backup-mongo.sh" || die "shellcheck findings"
  t "shellcheck (warning level) clean"
else
  echo "SKIP: shellcheck not installed"
fi

# ---------------------------------------------------------------- keys: full keyring (test only) and public-only keyring
GPG_FULL="$TMP/gnupg-full"; GPG_PUB="$TMP/gnupg-pub"; GPG_EXP="$TMP/gnupg-expired"
mkdir -m 700 "$GPG_FULL" "$GPG_PUB" "$GPG_EXP"
GNUPGHOME="$GPG_FULL" gpg --batch --passphrase '' --quick-generate-key 'Phase 10.1 Synthetic <p10@example.invalid>' rsa2048 encr 1d >/dev/null 2>&1
FPR="$(GNUPGHOME="$GPG_FULL" gpg --batch --with-colons --list-keys | awk -F: '$1=="fpr" {print $10; exit}')"
[[ "$FPR" =~ ^[0-9A-F]{40}$ ]] || die "ephemeral key generation"
GNUPGHOME="$GPG_FULL" gpg --batch --export "$FPR" > "$TMP/pub.gpg"
GNUPGHOME="$GPG_PUB" gpg --batch --import "$TMP/pub.gpg" >/dev/null 2>&1
if GNUPGHOME="$GPG_PUB" gpg --batch --list-secret-keys --with-colons 2>/dev/null | grep -q '^sec'; then die "backup keyring must be public-only"; fi
t "ephemeral key created; backup keyring contains the PUBLIC key only"

# An already-expired key (generated with a faked past system time).
GNUPGHOME="$GPG_EXP" gpg --batch --passphrase '' --faked-system-time 20200101T000000 --quick-generate-key 'Expired <x@example.invalid>' rsa2048 encr 1d >/dev/null 2>&1 || true
EXP_FPR="$(GNUPGHOME="$GPG_EXP" gpg --batch --with-colons --list-keys 2>/dev/null | awk -F: '$1=="fpr" {print $10; exit}')"

# ---------------------------------------------------------------- fakes
mkdir -p "$TMP/secrets" "$TMP/bin" "$TMP/backups"
write_secrets() {
  printf 'MONGO_BACKUP_USER=test_backup\nMONGO_BACKUP_PASSWORD=%s\n' "$PW" > "$TMP/secrets/mongo.env"
  chmod 600 "$TMP/secrets/mongo.env"
}
write_secrets
cat > "$TMP/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "${DOCKER_ARGS_LOG:?}"
case " $* " in
  *" inspect "*) exit 0 ;;
  *" mongodump --version "*) printf 'mongodump version 100.11.0\n' ;;
  *" mongosh "*)
    cat >/dev/null
    if [[ "${MOCK_MONGOSH_FAIL:-0}" == 1 ]]; then echo "MongoServerError: connect failed mongodb://test_backup:${MOCK_PW:-x}@127.0.0.1:27017/admin" >&2; exit 1; fi
    printf 'mongosh banner noise\n["admin","carpet","config"]\n'
    ;;
  *" mongodump "*)
    cat > "${DUMP_CONFIG_LOG:?}"
    if [[ "${MOCK_DUMP_FAIL:-0}" == 1 ]]; then
      echo "synthetic mongodump failure $(grep -o 'mongodb://[^"]*' "$DUMP_CONFIG_LOG")" >&2; exit 42
    fi
    if [[ "${MOCK_DUMP_SLEEP:-0}" != 0 ]]; then
      trap 'kill $(jobs -p) 2>/dev/null; exit 143' TERM
      sleep "$MOCK_DUMP_SLEEP" & wait $!
    fi
    printf 'SYNTHETIC-MONGO-ARCHIVE\n'
    ;;
  *) echo "unexpected fake docker args: $*" >&2; exit 90 ;;
esac
DOCKER
chmod 700 "$TMP/bin/docker"
cat > "$TMP/bin/gpg-wrap" <<'EOF'
#!/usr/bin/env bash
if [[ "${MOCK_GPG_FAIL:-0}" == 1 && " $* " == *" --encrypt "* ]]; then echo "synthetic gpg failure" >&2; exit 2; fi
exec gpg "$@"
EOF
chmod 700 "$TMP/bin/gpg-wrap"
REAL_SHA="$(command -v sha256sum)"
cat > "$TMP/bin/sha256sum" <<EOF
#!/usr/bin/env bash
if [[ "\${MOCK_SHA_FAIL:-0}" == 1 && "\${1:-}" == "-c" ]]; then echo "synthetic checksum failure" >&2; exit 1; fi
exec "$REAL_SHA" "\$@"
EOF
chmod 700 "$TMP/bin/sha256sum"

export DOCKER_ARGS_LOG="$TMP/docker-args.log" DUMP_CONFIG_LOG="$TMP/mongodump-config.yaml" MOCK_PW="$PW"
export PATH="$TMP/bin:$PATH"
BASE_ENV=(DOCKER_BIN="$TMP/bin/docker" BACKUP_SECRETS_FILE="$TMP/secrets/mongo.env" BACKUP_BASE_DIR="$TMP/backups"
          LOCK_DIR="$TMP/backups/.locks" MIN_FREE_KB=1 GPG_RECIPIENT="$FPR" GPG_EXPECTED_FINGERPRINT="$FPR" GNUPGHOME="$GPG_PUB")
: > "$TMP/all-output.log"
run() { # run [VAR=value ...]  -> sets RC; stdout in $TMP/out, stderr in $TMP/err
  set +e
  env "${BASE_ENV[@]}" ENVIRONMENT=staging MONGO_CONTAINER=synthetic-staging-mongo "$@" "$SCRIPT" >"$TMP/out" 2>"$TMP/err"
  RC=$?
  set -e
  cat "$TMP/out" "$TMP/err" >> "$TMP/all-output.log"
}
wait_for() { local i=0; until eval "$1"; do sleep 0.2; i=$((i+1)); (( i < 100 )) || return 1; done; }
work_dirs() { find "$TMP/backups" -maxdepth 1 -name '.work-*' | head -3; }
backup_dirs() { find "$TMP/backups/${1:-staging}" -name mongo.archive.gz.gpg -printf '%h\n' 2>/dev/null | sort; }
latest_failed() { find "$TMP/backups/failed/staging" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' | sort -n | tail -1 | cut -d' ' -f2-; }
json() { python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(eval(sys.argv[2]))' "$1" "$2"; }
tree_hash() { (cd "$1" && find . -type f | sort | xargs -r sha256sum | sha256sum | cut -d' ' -f1); }

# ================================================================ 1. successful synthetic dump
run
(( RC == 0 )) || die "synthetic staging backup failed (rc=$RC)"
grep -q 'BACKUP_RESULT=LOCAL_COMPLETE' "$TMP/out" || die "completion marker missing"
grep -q 'OVERALL_STATUS=PENDING' "$TMP/out" || die "overall status must be PENDING in output"
grep -qE -- 'mongodump --config .* --archive --gzip --oplog' "$DOCKER_ARGS_LOG" || die "dump flags"
if grep -E -- '--db|--collection' "$DOCKER_ARGS_LOG" >/dev/null; then die "--db/--collection must never be used with --oplog"; fi
grep -Fq "mongodb://test_backup:$PW@127.0.0.1:27017/?replicaSet=rs0&authSource=admin" "$DUMP_CONFIG_LOG" || die "dump URI must be deployment-root with admin authSource"
if grep -Fq '@127.0.0.1:27017/admin?' "$DUMP_CONFIG_LOG"; then die "database-scoped URI is incompatible with --oplog"; fi
D1="$(backup_dirs staging | head -1)"; [[ -n "$D1" ]] || die "backup directory missing"
"$VERIFY" "$D1" >/dev/null || die "local verification failed"
t "1. successful synthetic dump: full-replica-set flags, root URI, verified output"

# ================================================================ 2. GPG encryption with ephemeral key
GNUPGHOME="$GPG_FULL" gpg --batch --decrypt "$D1/mongo.archive.gz.gpg" > "$TMP/decrypted" 2>/dev/null
grep -q 'SYNTHETIC-MONGO-ARCHIVE' "$TMP/decrypted" || die "GPG roundtrip failed"
rm -f "$TMP/decrypted"
if grep -q 'SYNTHETIC-MONGO-ARCHIVE' "$D1/mongo.archive.gz.gpg"; then die "archive is not encrypted"; fi
[[ "$(json "$D1/manifest.json" "d['encryption']['recipient_fingerprint']")" == "$FPR" ]] || die "manifest fingerprint"
[[ "$(json "$D1/manifest.json" "d['encryption']['private_key_present_on_host']")" == False ]] || die "private-key flag"
python3 - "$D1" <<'PY' || die "manifest content"
import json, os, re, sys
m = json.load(open(os.path.join(sys.argv[1], 'manifest.json')))
assert re.fullmatch(r'[0-9a-f]{64}', m['artifacts'][0]['sha256']) and m['artifacts'][0]['size_bytes'] > 0
assert m['artifacts'][0]['file'] == 'mongo.archive.gz.gpg' and m['environment'] == 'staging' and m['backup_id']
assert m['script']['version'] and (m['script']['git_commit'] == 'unknown' or len(m['script']['git_commit']) == 40)
assert m['source']['dump_method'] == 'mongodump --archive --gzip --oplog' and '100.11.0' in m['source']['database_tools_version']
assert m['started_at_utc'].endswith('Z') and m['completed_at_utc'].endswith('Z') and m['local_result'] == 'LOCAL_COMPLETE'
assert m['database_inventory']['names'] == ['admin', 'carpet', 'config'] and 'password' not in json.dumps(m).lower()
PY
t "2. archive encrypted to exactly the verified key (decrypts only with the test-only private key); manifest has ID, env, UTC times, tool version, size, SHA-256, fingerprint, script version/commit"

# ================================================================ 3. invalid / missing recipient fingerprint
: > "$DOCKER_ARGS_LOG"
for bad in "Phase 10.1 Synthetic" "${FPR: -16}" "${FPR:0:39}" "${FPR}0" "ZZ${FPR:2}" ""; do
  run GPG_RECIPIENT="$bad" GPG_EXPECTED_FINGERPRINT="$bad"
  (( RC != 0 )) || die "invalid recipient '$bad' was accepted"
done
run GPG_EXPECTED_FINGERPRINT=0123456789ABCDEF0123456789ABCDEF01234567
{ (( RC != 0 )) && grep -q 'does not match the expected' "$TMP/err"; } || die "recipient/expected mismatch must fail"
run GPG_EXPECTED_FINGERPRINT=            # empty -> approved project fingerprint is the default
{ (( RC != 0 )) && grep -q 'does not match the expected' "$TMP/err"; } || die "ephemeral key must not satisfy the approved default fingerprint"
if grep -q -- '--oplog' "$DOCKER_ARGS_LOG"; then die "a dump started despite fingerprint failure"; fi
run GPG_RECIPIENT="$(printf '%s' "$FPR" | tr 'A-F' 'a-f')"
(( RC == 0 )) || die "lowercase full fingerprint should be normalised"
t "3. UID, short ID, wrong length, non-hex, empty, expected-mismatch and default-approved mismatch are rejected before any dump"

# ================================================================ 4. missing / unusable public key, private key on host
run GPG_RECIPIENT=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA GPG_EXPECTED_FINGERPRINT=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA
{ (( RC != 0 )) && grep -q 'not found' "$TMP/err"; } || die "missing public key must fail"
if [[ -n "$EXP_FPR" ]]; then
  GNUPGHOME="$GPG_EXP" gpg --batch --export "$EXP_FPR" > "$TMP/exp.gpg"
  GNUPGHOME="$GPG_PUB" gpg --batch --import "$TMP/exp.gpg" >/dev/null 2>&1
  run GPG_RECIPIENT="$EXP_FPR" GPG_EXPECTED_FINGERPRINT="$EXP_FPR"
  { (( RC != 0 )) && grep -q 'not usable' "$TMP/err"; } || die "expired key must be refused"
  t "4. missing and expired public keys are refused"
else
  t "4. missing public key refused (expired-key generation unsupported on this gpg: that part skipped)"
fi
run GNUPGHOME="$GPG_FULL"
{ (( RC != 0 )) && grep -q 'private key' "$TMP/err"; } || die "a host holding the private key must be refused"
run GNUPGHOME="$GPG_FULL" BACKUP_ALLOW_LOCAL_SECRET_KEY=1
(( RC == 0 )) || die "explicit test override should allow a local secret key"
OVR_DIR="$(sed -n 's/^BACKUP_DIR=//p' "$TMP/out")"
[[ "$(json "$OVR_DIR/manifest.json" "d['encryption']['private_key_present_on_host']")" == True ]] || die "override must be recorded in manifest"
t "4b. host holding the private key is refused (override is recorded in the manifest)"

# ================================================================ 5. MongoDB dump failure
H0="$(tree_hash "$TMP/backups/staging")"
run MOCK_DUMP_FAIL=1
(( RC != 0 )) || die "dump failure must exit non-zero"
[[ -z "$(work_dirs)" ]] || die "work directory left behind"
FAILED="$(latest_failed)"; [[ -n "$FAILED" ]] || die "failure record missing"
[[ "$(json "$FAILED/status.json" "d['status']")" == FAILED ]] || die "failure status"
if find "$FAILED" -name 'mongo.archive.gz.gpg*' | grep -q .; then die "failed run left an encrypted artifact"; fi
[[ "$(tree_hash "$TMP/backups/staging")" == "$H0" ]] || die "healthy backups changed by a failed run"
run MOCK_MONGOSH_FAIL=1
{ (( RC != 0 )) && grep -q 'inventory failed' "$TMP/err"; } || die "inventory failure must fail the backup"
t "5. dump/inventory failure: non-zero exit, FAILED record, no archive, healthy backups untouched"

# ================================================================ 6. encryption failure
run GPG_BIN="$TMP/bin/gpg-wrap" MOCK_GPG_FAIL=1
(( RC != 0 )) || die "encryption failure must exit non-zero"
[[ "$(json "$(latest_failed)/status.json" "d['status']")" == FAILED ]] || die "status after encryption failure"
if find "$TMP/backups" -name '*.partial' | grep -q .; then die "partial encrypted file left behind"; fi
t "6. encryption failure: FAILED record, no partial artifact"

# ================================================================ 7. checksum failure
COUNT_BEFORE="$(backup_dirs staging | wc -l)"
run MOCK_SHA_FAIL=1
(( RC != 0 )) || die "checksum failure must exit non-zero"
[[ -z "$(work_dirs)" ]] || die "work directory left behind after checksum failure"
[[ "$(backup_dirs staging | wc -l)" == "$COUNT_BEFORE" ]] || die "a backup was published despite checksum failure"
[[ "$(json "$(latest_failed)/status.json" "d['status']")" == FAILED ]] || die "status after checksum failure"
t "7. checksum verification failure: nothing published, FAILED record"

# ================================================================ 8. insufficient disk space
: > "$DOCKER_ARGS_LOG"
run MIN_FREE_KB=999999999999999
{ (( RC != 0 )) && grep -q 'free disk space' "$TMP/err"; } || die "low disk space must fail"
if grep -q -- '--oplog' "$DOCKER_ARGS_LOG"; then die "dump started despite insufficient space"; fi
[[ -z "$(work_dirs)" ]] || die "work dir created despite insufficient space"
run MIN_FREE_KB=abc; (( RC != 0 )) || die "non-numeric MIN_FREE_KB accepted"
t "8. insufficient disk space: fails before any dump; invalid threshold rejected"

# ================================================================ 11a/9. status while running + concurrency
(
  rc=0
  env "${BASE_ENV[@]}" ENVIRONMENT=staging MONGO_CONTAINER=synthetic-staging-mongo MOCK_DUMP_SLEEP=4 "$SCRIPT" >"$TMP/bg.out" 2>"$TMP/bg.err" || rc=$?
  echo "$rc" > "$TMP/bg.rc"
) &
wait_for '[[ -n "$(work_dirs)" && -f "$(work_dirs | head -1)/status.json" ]]' || die "background backup did not start"
WD="$(work_dirs | head -1)"
for _ in 1 2 3 4 5; do   # atomic status: always valid JSON while running
  [[ "$(json "$WD/status.json" "d['status']+'/'+d['local']['status']+'/'+d['result']")" == PENDING/PENDING/IN_PROGRESS ]] || die "in-progress status"
  sleep 0.1
done
t "11a. status.json is valid and PENDING/IN_PROGRESS while the dump runs"
run
{ (( RC != 0 )) && grep -q 'already running' "$TMP/err"; } || die "concurrent staging backup must be refused"
run ENVIRONMENT=production MONGO_CONTAINER=synthetic-mongo
(( RC == 0 )) || die "production must not be blocked by a staging lock"
wait_for '[[ -f "$TMP/bg.rc" ]]' || die "background backup did not finish"
[[ "$(cat "$TMP/bg.rc")" == 0 ]] || die "background backup failed"
t "9. concurrency: second run for the same environment refused; the other environment is unaffected"

# ================================================================ 10. interruption
(
  env "${BASE_ENV[@]}" ENVIRONMENT=staging MONGO_CONTAINER=synthetic-staging-mongo MOCK_DUMP_SLEEP=30 "$SCRIPT" >"$TMP/int.out" 2>"$TMP/int.err" &
  pid=$!; echo "$pid" > "$TMP/int.pid"; rc=0; wait "$pid" || rc=$?; echo "$rc" > "$TMP/int.rc"
) &
wait_for '[[ -n "$(work_dirs)" && -s "$TMP/int.pid" ]]' || die "interrupt target did not start"
sleep 0.7
kill -TERM "$(cat "$TMP/int.pid")"
wait_for '[[ -f "$TMP/int.rc" ]]' || die "interrupted run did not exit"
[[ "$(cat "$TMP/int.rc")" == 143 ]] || die "interrupted run exit code: $(cat "$TMP/int.rc")"
[[ -z "$(work_dirs)" ]] || die "work directory left after interruption"
if find "$TMP/backups" -name '*.partial' | grep -q .; then die "partial file left after interruption"; fi
FAILED="$(latest_failed)"
grep -q 'interrupted by signal' "$FAILED/status.json" || die "interruption not recorded"
[[ "$(json "$FAILED/status.json" "d['status']")" == FAILED ]] || die "interrupted status"
t "10. SIGTERM mid-dump: exit 143, FAILED/interrupted record, no work dir, no partial file"

STALE="$TMP/backups/.work-staging-20200101T000000Z-deadbeef"; mkdir -m 700 "$STALE"; echo x > "$STALE/mongo.archive.gz.gpg.partial"
run
(( RC == 0 )) || die "run after stale work dir failed"
REC="$TMP/backups/failed/staging/20200101T000000Z-deadbeef-interrupted"
[[ ! -e "$STALE" && -f "$REC/status.json" ]] || die "stale work dir not recovered"
[[ ! -e "$REC/mongo.archive.gz.gpg.partial" ]] || die "stale partial not removed"
t "10b. a work directory left by a killed run is recovered into failed/ as FAILED"

# ================================================================ 11/12. final status, remote pending
D2="$(backup_dirs staging | tail -1)"
"$VERIFY" "$D2" >/dev/null || die "verify after reruns"
python3 - "$D2" <<'PY' || die "final status.json"
import json, os, sys
s = json.load(open(os.path.join(sys.argv[1], 'status.json')))
assert s['status'] == 'PENDING' and s['local']['status'] == 'SUCCESS' and s['result'] == 'LOCAL_COMPLETE'
assert s['local']['completed_at_utc'] and s['started_at_utc'] and s['updated_at_utc']
assert s['destinations'] == {'parspack_cloud_storage': 'PENDING', 'google_drive': 'PENDING'}
PY
for d in $(backup_dirs staging) $(backup_dirs production); do
  [[ "$(json "$d/status.json" "d['status']")" == PENDING ]] || die "overall status must never be SUCCESS/PARTIAL from the local script"
done
t "11. status.json: IN_PROGRESS -> local SUCCESS (LOCAL_COMPLETE) with overall PENDING; failures -> FAILED"
t "12. remote destinations stay PENDING; overall status is never SUCCESS/PARTIAL locally"

# ================================================================ 13. no plaintext
if grep -rl 'SYNTHETIC-MONGO-ARCHIVE' "$TMP/backups" >/dev/null 2>&1; then die "plaintext dump found under the backup tree"; fi
UNEXPECTED="$(find "$TMP/backups" -type f ! -name mongo.archive.gz.gpg ! -name manifest.json ! -name status.json ! -name databases.json ! -name SHA256SUMS ! -name diagnostics.log ! -name '*.lock' | head -3)"
[[ -z "$UNEXPECTED" ]] || die "unexpected files: $UNEXPECTED"
t "13. no plaintext dump anywhere and only expected artifact files exist"

# ================================================================ 14. no secrets in output/logs
run MOCK_DUMP_FAIL=1
run MOCK_MONGOSH_FAIL=1
if grep -F "$PW" "$TMP/all-output.log" >/dev/null; then die "password appeared in script output"; fi
if grep -F "$PW" "$DOCKER_ARGS_LOG" >/dev/null; then die "password appeared in Docker argv"; fi
if grep -rF "$PW" "$TMP/backups" >/dev/null 2>&1; then die "password stored in backup tree"; fi
if grep -rE 'BEGIN PGP (PRIVATE|SECRET)' "$TMP/backups" >/dev/null 2>&1; then die "private key material in backup tree"; fi
grep -rq '\*\*\*' "$TMP/backups/failed/staging" || die "masked diagnostics expected in a failure record"
t "14. password never in output, Docker argv, manifests or failure records (diagnostics are masked)"

# ================================================================ 15. rerun after failure keeps healthy backups
HB="$(backup_dirs staging | head -1)"; HASH_BEFORE="$(tree_hash "$HB")"; ALL_BEFORE="$(backup_dirs staging | wc -l)"
run MOCK_DUMP_FAIL=1; (( RC != 0 )) || die "expected failure"
run GPG_BIN="$TMP/bin/gpg-wrap" MOCK_GPG_FAIL=1; (( RC != 0 )) || die "expected failure"
{ [[ "$(tree_hash "$HB")" == "$HASH_BEFORE" ]] && [[ "$(backup_dirs staging | wc -l)" == "$ALL_BEFORE" ]]; } || die "failed runs altered healthy backups"
run; (( RC == 0 )) || die "rerun after failures"
{ [[ "$(tree_hash "$HB")" == "$HASH_BEFORE" ]] && [[ "$(backup_dirs staging | wc -l)" == "$((ALL_BEFORE+1))" ]]; } || die "rerun must add a new backup and keep the old one byte-identical"
t "15. failed attempts never alter a healthy backup; the rerun publishes a new, separate one"

# ================================================================ extra guardrails
run ENVIRONMENT=production MONGO_CONTAINER=synthetic-staging-mongo; (( RC != 0 )) || die "production->staging container accepted"
run MONGO_CONTAINER=synthetic-mongo; (( RC != 0 )) || die "staging->non-staging container accepted"
run MONGO_HOSTS='bad host:1'; (( RC != 0 )) || die "bad MONGO_HOSTS accepted"
run MONGO_RS='rs0;x'; (( RC != 0 )) || die "bad MONGO_RS accepted"
run MONGO_CONTAINER=; (( RC != 0 )) || die "missing container accepted"
run ENVIRONMENT=dev; (( RC == 2 )) || die "invalid environment must exit 2"
t "extra: cross-environment container guard, host/replica-set validation, required config"
printf 'MONGO_BACKUP_USER=test_backup\nMONGO_BACKUP_PASSWORD=%s\nEVIL=$(touch %s/pwned)\n' "$PW" "$TMP" > "$TMP/secrets/mongo.env"
chmod 600 "$TMP/secrets/mongo.env"
run; (( RC == 0 )) || die "secrets file with extra lines should still work"
[[ ! -e "$TMP/pwned" ]] || die "secrets file content was executed"
write_secrets
chmod 644 "$TMP/secrets/mongo.env"; run; (( RC != 0 )) || die "permissive secrets accepted"; chmod 600 "$TMP/secrets/mongo.env"
t "extra: secrets file is parsed, never executed; permissive permissions rejected"

D3="$(backup_dirs staging | tail -1)"
echo stray > "$D3/dump.archive"; if "$VERIFY" "$D3" >/dev/null 2>&1; then die "stray (possible plaintext) file not detected"; fi; rm -f "$D3/dump.archive"
if EXPECTED_GPG_FINGERPRINT=0123456789ABCDEF0123456789ABCDEF01234567 "$VERIFY" "$D3" >/dev/null 2>&1; then die "fingerprint pin ignored"; fi
"$VERIFY" "$D3" >/dev/null || die "verify should pass again"
printf 'tamper\n' >> "$D3/mongo.archive.gz.gpg"; if "$VERIFY" "$D3" >/dev/null 2>&1; then die "tamper was not detected"; fi
t "extra: verify detects tampering, stray files and fingerprint mismatch"

echo "BACKUP TEST RESULT: PASS ($PASS test groups)"
