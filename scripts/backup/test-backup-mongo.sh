#!/usr/bin/env bash
# Phase 10.1.4 synthetic tests. Fake Docker, ephemeral GPG keys, temporary directories only.
# No MongoDB, no VPS, no real credentials, no real data, no real keyring is touched.
#
# TEST-ONLY GPG MECHANISM: the production script has NO override of any kind (no env var, no flag).
# To use ephemeral keys, this harness writes a COPY of the script into a temp directory in which exactly one
# line (the APPROVED_GPG_FINGERPRINT constant) is rewritten, and asserts that the copy differs from the real
# script in that single line. The real script is also run against the ephemeral key to prove it is refused.
# shellcheck disable=SC1090
set -Eeuo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT_REAL="$ROOT/scripts/backup/backup-mongo.sh"
VERIFY="$ROOT/scripts/backup/verify-local-backup.sh"

# The backup refuses to run as root (the recovery scan's access-control analysis needs a dedicated non-root user),
# so this suite must run unprivileged. Started as root, it first proves the refusal, then re-runs itself as 'nobody'.
if (( EUID == 0 )); then
  rc=0; out="$(ENVIRONMENT=staging "$SCRIPT_REAL" 2>&1)" || rc=$?
  if (( rc == 0 )) || ! grep -q 'non-root' <<<"$out"; then echo "FAIL: the backup script must refuse to run as root" >&2; exit 1; fi
  echo "ROOT STAGE PASS: the backup script refuses to run as root; re-running the suite as an unprivileged user"
  command -v setpriv >/dev/null 2>&1 || { echo "FAIL: setpriv is required to drop privileges" >&2; exit 1; }
  RUNROOT="$(mktemp -d)"; mkdir -p "$RUNROOT/scripts" "$RUNROOT/home"
  cp -r "$ROOT/scripts/backup" "$RUNROOT/scripts/"; chown -R 65534:65534 "$RUNROOT"; chmod 755 "$RUNROOT"
  rc=0; setpriv --reuid=65534 --regid=65534 --clear-groups env HOME="$RUNROOT/home" PATH="$PATH" bash "$RUNROOT/scripts/backup/test-backup-mongo.sh" || rc=$?
  rm -rf "$RUNROOT"; exit "$rc"
fi
# Model fidelity: the supported deployment is a DEDICATED service account that owns no other long-lived processes.
# A normal login/CI user usually does (e.g. `systemd --user`, `(sd-pam)`, agents: same-user, non-dumpable), which makes
# the recovery scan INCONCLUSIVE by design. If this user has such processes and passwordless sudo exists, re-run the
# whole suite via sudo; the root stage below then drops to the unprivileged 'nobody' account.
if (( EUID != 0 )); then
  PROBE="$(mktemp -d)"; probe_out="$(python3 "$ROOT/scripts/backup/lib/scan-workdir.py" "$PROBE" 2>&1 || true)"; rmdir "$PROBE"
  if grep -q 'same-user process is not inspectable' <<<"$probe_out"; then
    if command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
      echo "NOTE: this account has uninspectable same-user processes; re-running the suite under a dedicated account via sudo"
      exec sudo -n env PATH="$PATH" bash "$ROOT/scripts/backup/test-backup-mongo.sh"
    fi
    echo "WARNING: this account has uninspectable same-user processes and no sudo is available; recovery tests may report INCONCLUSIVE" >&2
  fi
fi
TMP="$(mktemp -d)"
cleanup() {
  rc=$?
  jobs -p | xargs -r kill 2>/dev/null || true
  for f in "$TMP"/p-*/*.pid "$TMP"/opener.pid; do
    if [[ -s "$f" ]]; then kill -KILL "$(cat "$f")" 2>/dev/null || true; fi
  done
  rm -rf "$TMP"; exit "$rc"
}
trap cleanup EXIT INT TERM
PASS=0; SKIPS=0
t() { PASS=$((PASS+1)); echo "PASS $PASS: $*"; }
skip() { SKIPS=$((SKIPS+1)); echo "SKIP: $*"; }
gh_msg() { # visible as a check annotation when running inside GitHub Actions (log files are not always reachable)
  if [[ "${GITHUB_ACTIONS:-}" == true ]]; then printf '::%s title=backup-test::%s\n' "$1" "$(printf '%s' "$2" | head -c 3500 | sed ':a;N;$!ba;s/%/%25/g;s/\r/%0D/g;s/\n/%0A/g')"; fi
}
die() {
  gh_msg error "FAIL: $* | last stderr: $(tail -n 12 "$TMP/err" 2>/dev/null) | bg.err: $(tail -n 6 "$TMP/bg.err" 2>/dev/null)"
  echo "FAIL: $*" >&2
  for f in err bg.err; do if [[ -f "$TMP/$f" ]]; then echo "--- $f ---" >&2; tail -n 12 "$TMP/$f" >&2; fi; done
  exit 1
}
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  mkdir -m 700 "$TMP/probe"
  gh_msg notice "env: uid=$(id -u) user=$(id -un) gpg=$(gpg --version | head -1) ps=$(command -v ps) shellcheck=$(command -v shellcheck || echo none) scan: $(python3 "$ROOT/scripts/backup/lib/scan-workdir.py" "$TMP/probe" 2>&1 | head -8) | same-user procs: $(ps -u "$(id -u)" -o pid=,comm= | head -25 | tr '\n' ';')"
fi
PW='synthetic-password-not-real'
APPROVED='43F38F65C7022C9AA187DCFCCFF200A452586EB0'

# ---------------------------------------------------------------- static checks
for f in "$SCRIPT_REAL" "$VERIFY" "$ROOT/scripts/backup/test-backup-mongo.sh"; do bash -n "$f" || die "bash syntax: $f"; done
t "bash syntax checks"
if command -v shellcheck >/dev/null 2>&1; then
  shellcheck -S warning "$SCRIPT_REAL" "$VERIFY" "$ROOT/scripts/backup/test-backup-mongo.sh" || die "shellcheck findings"
  t "shellcheck (warning level) clean"
else
  skip "shellcheck not installed (install it to run this check)"
fi
grep -q "^APPROVED_GPG_FINGERPRINT=\"$APPROVED\"$" "$SCRIPT_REAL" || die "approved fingerprint constant changed"
for forbidden in GPG_EXPECTED_FINGERPRINT BACKUP_ALLOW_LOCAL_SECRET_KEY TEST_MODE NODE_ENV 'DOCKER_BIN:-' 'GPG_BIN:-' 'PYTHON_BIN:-' 'LOCK_DIR:-'; do
  if grep -qF -- "$forbidden" "$SCRIPT_REAL"; then die "production script contains override surface: $forbidden"; fi
done
t "production script contains no override/bypass surface and keeps the approved fingerprint constant"

# ---------------------------------------------------------------- keys
GPG_FULL="$TMP/gnupg-full"; GPG_PUB="$TMP/gnupg-pub"; GPG_EXP="$TMP/gnupg-expired"; GPG_OTHER="$TMP/gnupg-other"
mkdir -m 700 "$GPG_FULL" "$GPG_PUB" "$GPG_EXP" "$GPG_OTHER"
REAL_GPG="$(command -v gpg)"
GNUPGHOME="$GPG_FULL" "$REAL_GPG" --batch --passphrase '' --quick-generate-key 'Phase 10.1.4 Synthetic <p10@example.invalid>' rsa2048 encr 1d >/dev/null 2>&1
FPR="$(GNUPGHOME="$GPG_FULL" "$REAL_GPG" --batch --with-colons --list-keys | awk -F: '$1=="fpr" {print $10; exit}')"
[[ "$FPR" =~ ^[0-9A-F]{40}$ && "$FPR" != "$APPROVED" ]] || die "ephemeral key generation"
GNUPGHOME="$GPG_FULL" "$REAL_GPG" --batch --export "$FPR" > "$TMP/pub.gpg"
GNUPGHOME="$GPG_PUB" "$REAL_GPG" --batch --import "$TMP/pub.gpg" >/dev/null 2>&1
GNUPGHOME="$GPG_EXP" "$REAL_GPG" --batch --passphrase '' --faked-system-time 20200101T000000 --quick-generate-key 'Expired <x@example.invalid>' rsa2048 encr 1d >/dev/null 2>&1 || true
EXP_FPR="$(GNUPGHOME="$GPG_EXP" "$REAL_GPG" --batch --with-colons --list-keys 2>/dev/null | awk -F: '$1=="fpr" {print $10; exit}')"
GNUPGHOME="$GPG_OTHER" "$REAL_GPG" --batch --passphrase '' --quick-generate-key 'Other Secret <o@example.invalid>' rsa2048 encr 1d >/dev/null 2>&1
GNUPGHOME="$GPG_OTHER" "$REAL_GPG" --batch --import "$TMP/pub.gpg" >/dev/null 2>&1
if GNUPGHOME="$GPG_PUB" "$REAL_GPG" --batch --list-secret-keys --with-colons 2>/dev/null | grep -q '^sec'; then die "backup keyring must be public-only"; fi
t "ephemeral keys created; the backup keyring holds the PUBLIC key only"

mkcopy() { # mkcopy <fingerprint> <name> : prints path of a temp copy whose ONLY difference is the pinned constant
  local d="$TMP/copies/$2"; mkdir -p "$d"
  sed "s/^APPROVED_GPG_FINGERPRINT=\"[0-9A-F]*\"/APPROVED_GPG_FINGERPRINT=\"$1\"/" "$SCRIPT_REAL" > "$d/backup-mongo.sh"
  chmod 700 "$d/backup-mongo.sh"
  rm -rf "${d:?}/lib"; cp -r "$ROOT/scripts/backup/lib" "$d/lib"; chmod 755 "$d/lib"; chmod 644 "$d/lib"/*
  [[ "$(diff "$SCRIPT_REAL" "$d/backup-mongo.sh" | grep -c '^<')" == 1 ]] || die "test copy must differ in exactly one line"
  diff -r "$ROOT/scripts/backup/lib" "$d/lib" >/dev/null || die "test copy: helper library must be identical"
  printf '%s' "$d/backup-mongo.sh"
}
SCRIPT_COPY="$(mkcopy "$FPR" main)"
t "test-only harness copy differs from the production script in exactly one line (the pinned constant)"

# gpg-agent daemons started by key generation/decryption are same-user, non-dumpable processes. The recovery scan
# CORRECTLY treats such an uninspectable same-user process as INCONCLUSIVE, so the harness stops its own agents
# before the recovery sections (operational note: the service account must not run such daemons during recovery).
quiesce_agents() {
  local h
  for h in "$TMP"/gnupg-* "$TMP"/h-*; do
    if [[ -d "$h" ]]; then GNUPGHOME="$h" gpgconf --kill all >/dev/null 2>&1 || true; fi
  done
  sleep 0.5
}
quiesce_agents

# ---------------------------------------------------------------- fakes (all via PATH; production has no *_BIN overrides)
mkdir -p "$TMP/secrets" "$TMP/bin" "$TMP/bin-gpg"; mkdir -m 700 "$TMP/backups"
write_secrets() { printf 'MONGO_BACKUP_USER=test_backup\nMONGO_BACKUP_PASSWORD=%s\n' "$PW" > "$TMP/secrets/mongo.env"; chmod 600 "$TMP/secrets/mongo.env"; }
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
    if [[ "${MOCK_CLOSE_LOCK_FD:-0}" == 1 ]]; then exec 9>&-; fi
    if [[ "${MOCK_DUMP_FAIL:-0}" == 1 ]]; then
      echo "synthetic mongodump failure $(grep -o 'mongodb://[^"]*' "$DUMP_CONFIG_LOG")" >&2; exit 42
    fi
    if [[ "${MOCK_DUMP_SLEEP:-0}" != 0 ]]; then
      d="${MOCK_PIDDIR:?}"; mkdir -p "$d"
      trap 'kill $(jobs -p) 2>/dev/null; exit 143' TERM
      sleep "$MOCK_DUMP_SLEEP" & echo $! > "$d/sleep.pid"; echo $$ > "$d/docker.pid"; : > "$d/started"
      wait $!
    fi
    printf 'SYNTHETIC-MONGO-ARCHIVE\n'
    ;;
  *) echo "unexpected fake docker args: $*" >&2; exit 90 ;;
esac
DOCKER
chmod 700 "$TMP/bin/docker"
cat > "$TMP/bin-gpg/gpg" <<EOF
#!/usr/bin/env bash
if [[ " \$* " == *" --encrypt "* ]]; then
  if [[ -n "\${MOCK_PIDDIR:-}" ]]; then mkdir -p "\$MOCK_PIDDIR"; echo \$\$ > "\$MOCK_PIDDIR/gpg.pid"; fi
  if [[ "\${MOCK_CLOSE_LOCK_FD:-0}" == 1 ]]; then exec 9>&-; fi
  if [[ "\${MOCK_GPG_FAIL:-0}" == 1 ]]; then echo "synthetic gpg failure" >&2; exit 2; fi
fi
exec "$REAL_GPG" "\$@"
EOF
chmod 700 "$TMP/bin-gpg/gpg"
REAL_SHA="$(command -v sha256sum)"
cat > "$TMP/bin/sha256sum" <<EOF
#!/usr/bin/env bash
if [[ "\${MOCK_SHA_FAIL:-0}" == 1 && "\${1:-}" == "-c" ]]; then echo "synthetic checksum failure" >&2; exit 1; fi
exec "$REAL_SHA" "\$@"
EOF
chmod 700 "$TMP/bin/sha256sum"

export DOCKER_ARGS_LOG="$TMP/docker-args.log" DUMP_CONFIG_LOG="$TMP/mongodump-config.yaml" MOCK_PW="$PW"
export PATH="$TMP/bin-gpg:$TMP/bin:$PATH"
LOCKFILE="$TMP/backups/.locks/staging.lock"
BASE_ENV=(BACKUP_SECRETS_FILE="$TMP/secrets/mongo.env" BACKUP_BASE_DIR="$TMP/backups" MIN_FREE_KB=1 GPG_RECIPIENT="$FPR" GNUPGHOME="$GPG_PUB")
: > "$TMP/all-output.log"
RUN_SCRIPT="$SCRIPT_COPY"
run() { # run [VAR=value ...] -> RC; stdout $TMP/out, stderr $TMP/err
  set +e
  env "${BASE_ENV[@]}" ENVIRONMENT=staging MONGO_CONTAINER=synthetic-staging-mongo "$@" "$RUN_SCRIPT" >"$TMP/out" 2>"$TMP/err"
  RC=$?
  set -e
  cat "$TMP/out" "$TMP/err" >> "$TMP/all-output.log"
}
run_real() { local save="$RUN_SCRIPT"; RUN_SCRIPT="$SCRIPT_REAL"; run "$@"; RUN_SCRIPT="$save"; }
wait_for() { local i=0; until eval "$1"; do sleep 0.2; i=$((i+1)); (( i < 150 )) || return 1; done; }
work_dirs() { find "$TMP/backups" -maxdepth 1 -name '.work-*' | head -3; }
backup_dirs() { find "$TMP/backups/${1:-staging}" -name mongo.archive.gz.gpg -printf '%h\n' 2>/dev/null | sort; }
latest_failed() { find "$TMP/backups/failed/staging" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' | sort -n | tail -1 | cut -d' ' -f2-; }
json() { python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(eval(sys.argv[2]))' "$1" "$2"; }
tree_hash() { (cd "$1" && find . -type f | sort | xargs -r sha256sum | sha256sum | cut -d' ' -f1); }
pid_running() { local st; [[ -r "/proc/$1/stat" ]] || return 1; st="$(sed 's/.*) //' "/proc/$1/stat" | cut -c1)"; [[ "$st" != Z ]]; }
all_stopped() { local f; for f in "$@"; do if [[ -s "$f" ]] && pid_running "$(cat "$f")"; then return 1; fi; done; return 0; }
lock_free() { flock -n "$LOCKFILE" true 2>/dev/null; }
no_dump_started() { if grep -q -- '--oplog' "$DOCKER_ARGS_LOG"; then return 1; fi; return 0; }
# A background job of a non-interactive shell starts with SIGINT ignored; python restores the default (as in a real
# terminal/systemd run) and then exec()s the script under the SAME pid.
start_bg() { # start_bg <tag> <sleep-seconds> [VAR=value...]: background backup; returns once mongodump (and gpg) are running
  local tag="$1" sl="$2"; shift 2
  rm -rf "$TMP/$tag.rc" "$TMP/$tag.pid" "$TMP/p-$tag"
  (
    env "${BASE_ENV[@]}" ENVIRONMENT=staging MONGO_CONTAINER=synthetic-staging-mongo MOCK_PIDDIR="$TMP/p-$tag" MOCK_DUMP_SLEEP="$sl" "$@" \
      python3 -c 'import os, signal, sys; signal.signal(signal.SIGINT, signal.SIG_DFL); os.execv(sys.argv[1], sys.argv[1:])' "$RUN_SCRIPT" >"$TMP/$tag.out" 2>"$TMP/$tag.err" &
    pid=$!; echo "$pid" > "$TMP/$tag.pid"; rc=0; wait "$pid" || rc=$?; echo "$rc" > "$TMP/$tag.rc"
  ) &
  wait_for "[[ -e '$TMP/p-$tag/started' && -s '$TMP/p-$tag/gpg.pid' && -s '$TMP/$tag.pid' ]]" || die "background backup '$tag' did not start"
}
pids_of() { echo "$TMP/p-$1/docker.pid" "$TMP/p-$1/sleep.pid" "$TMP/p-$1/gpg.pid"; }

# ================================================================ 1. successful synthetic dump
run
(( RC == 0 )) || die "synthetic staging backup failed (rc=$RC)"
grep -q 'BACKUP_RESULT=LOCAL_COMPLETE' "$TMP/out" || die "completion marker missing"
grep -q 'OVERALL_STATUS=PENDING' "$TMP/out" || die "overall status must be PENDING in output"
grep -qE -- 'mongodump --config .* --archive --gzip --oplog' "$DOCKER_ARGS_LOG" || die "dump flags"
if grep -E -- '--db|--collection' "$DOCKER_ARGS_LOG" >/dev/null; then die "--db/--collection must never be used with --oplog"; fi
grep -Fq "mongodb://test_backup:$PW@127.0.0.1:27017/?replicaSet=rs0&authSource=admin" "$DUMP_CONFIG_LOG" || die "dump URI must be deployment-root with admin authSource"
D1="$(backup_dirs staging | head -1)"; [[ -n "$D1" ]] || die "backup directory missing"
"$VERIFY" "$D1" >/dev/null || die "local verification failed"
t "1. successful synthetic dump: full-replica-set flags, root URI, verified output"

# ================================================================ 2. GPG encryption with ephemeral key
GNUPGHOME="$GPG_FULL" "$REAL_GPG" --batch --decrypt "$D1/mongo.archive.gz.gpg" 2>/dev/null | grep -q 'SYNTHETIC-MONGO-ARCHIVE' || die "GPG roundtrip failed"
if grep -q 'SYNTHETIC-MONGO-ARCHIVE' "$D1/mongo.archive.gz.gpg"; then die "archive is not encrypted"; fi
[[ "$(json "$D1/manifest.json" "d['encryption']['recipient_fingerprint']")" == "$FPR" ]] || die "manifest fingerprint"
python3 - "$D1" <<'PY' || die "manifest content"
import json, os, re, sys
m = json.load(open(os.path.join(sys.argv[1], 'manifest.json')))
assert re.fullmatch(r'[0-9a-f]{64}', m['artifacts'][0]['sha256']) and m['artifacts'][0]['size_bytes'] > 0
assert m['artifacts'][0]['file'] == 'mongo.archive.gz.gpg' and m['environment'] == 'staging' and m['backup_id']
assert m['script']['version'] == '10.1.4' and (m['script']['git_commit'] == 'unknown' or len(m['script']['git_commit']) == 40)
assert m['source']['dump_method'] == 'mongodump --archive --gzip --oplog' and '100.11.0' in m['source']['database_tools_version']
assert m['started_at_utc'].endswith('Z') and m['completed_at_utc'].endswith('Z') and m['local_result'] == 'LOCAL_COMPLETE'
assert m['encryption']['private_key_present_on_host'] is False and m['encryption']['single_recipient_verified'] is True
assert m['database_inventory']['names'] == ['admin', 'carpet', 'config'] and 'password' not in json.dumps(m).lower()
PY
t "2. archive encrypted to exactly the verified key; manifest complete (ID, env, UTC, tool version, size, SHA-256, fingerprint, script version)"

quiesce_agents
# ================================================================ 3. fingerprint pinning (production trust anchor)
: > "$DOCKER_ARGS_LOG"
for bad in "Phase 10.1.4 Synthetic" "${FPR: -16}" "${FPR:0:39}" "${FPR}0" "ZZ${FPR:2}" ""; do
  run GPG_RECIPIENT="$bad"; (( RC != 0 )) || die "invalid recipient '$bad' was accepted"
done
no_dump_started || die "dump started for an invalid recipient"
# The REAL script: the ephemeral key must be refused no matter which env vars try to redefine the anchor.
for extra in "X=1" "GPG_EXPECTED_FINGERPRINT=$FPR" "NODE_ENV=test" "TEST_MODE=1" "CI=true" "BACKUP_TEST_FINGERPRINT=$FPR"; do
  run_real "$extra"
  { (( RC != 0 )) && grep -q 'does not match the approved fingerprint' "$TMP/err"; } || die "real script accepted the ephemeral key with $extra"
done
if grep -q 'NOTE' "$TMP/err"; then die "mismatch must be a hard failure, not a NOTE"; fi
no_dump_started || die "dump started although the fingerprint mismatched"
run_real GPG_RECIPIENT="$APPROVED"   # approved fingerprint, but its key is not in the keyring
{ (( RC != 0 )) && grep -q 'not found' "$TMP/err"; } || die "approved fingerprint without a key must fail"
run GPG_RECIPIENT="$(printf '%s' "$FPR" | tr 'A-F' 'a-f')"
(( RC == 0 )) || die "lowercase form of the pinned fingerprint should be normalised"
t "3. real script refuses any non-approved fingerprint (UID/short/malformed/ephemeral) with a hard failure before any dump; env vars cannot redefine the anchor"

# ================================================================ 4. unusable keys
MISSING="$(printf 'A%.0s' $(seq 1 40))"
SAVE="$RUN_SCRIPT"; RUN_SCRIPT="$(mkcopy "$MISSING" missing)"; run GPG_RECIPIENT="$MISSING"; RUN_SCRIPT="$SAVE"
{ (( RC != 0 )) && grep -q 'not found' "$TMP/err"; } || die "missing public key must fail"
if [[ -n "$EXP_FPR" ]]; then
  GNUPGHOME="$GPG_EXP" "$REAL_GPG" --batch --export "$EXP_FPR" > "$TMP/exp.gpg"
  cp -a "$GPG_PUB" "$TMP/gnupg-pub-exp"; GNUPGHOME="$TMP/gnupg-pub-exp" "$REAL_GPG" --batch --import "$TMP/exp.gpg" >/dev/null 2>&1
  SAVE="$RUN_SCRIPT"; RUN_SCRIPT="$(mkcopy "$EXP_FPR" expired)"
  run GPG_RECIPIENT="$EXP_FPR" GNUPGHOME="$TMP/gnupg-pub-exp"; RUN_SCRIPT="$SAVE"
  { (( RC != 0 )) && grep -q 'not usable' "$TMP/err"; } || die "expired key must be refused"
  t "4. missing and expired public keys are refused"
else
  skip "expired-key part of test 4: this gpg could not create a key with a faked past system time"
  t "4. missing public key is refused"
fi

# ================================================================ 5. private-key protection (fail closed, no bypass)
: > "$DOCKER_ARGS_LOG"
run GNUPGHOME="$GPG_FULL"
{ (( RC != 0 )) && grep -q 'private key' "$TMP/err"; } || die "private key for the approved recipient must stop the backup"
run GNUPGHOME="$GPG_OTHER"
{ (( RC != 0 )) && grep -q 'private key' "$TMP/err"; } || die "a private key for ANOTHER identity must also stop the backup"
for bypass in BACKUP_ALLOW_LOCAL_SECRET_KEY=1 ALLOW_PRIVATE_KEY=1 TEST_MODE=1 NODE_ENV=test CI=true GPG_ALLOW_SECRET=1; do
  run GNUPGHOME="$GPG_FULL" "$bypass"
  (( RC != 0 )) || die "environment bypass $bypass disabled the private-key check"
done
no_dump_started || die "dump started although a private key was present"
t "5a. private key (approved recipient or any other identity) stops the backup; no environment variable can bypass it"

mk_home() { rm -rf "$TMP/h-$1"; cp -a "$GPG_PUB" "$TMP/h-$1"; rm -rf "$TMP/h-$1/S.gpg-agent"*; printf '%s' "$TMP/h-$1"; }
run GNUPGHOME="$TMP/does-not-exist"; (( RC != 0 )) || die "missing GnuPG home accepted"
: > "$TMP/home-is-a-file"; chmod 600 "$TMP/home-is-a-file"; run GNUPGHOME="$TMP/home-is-a-file"; (( RC != 0 )) || die "file as GnuPG home accepted"
H="$(mk_home broad)"; chmod 755 "$H"; run GNUPGHOME="$H"
{ (( RC != 0 )) && grep -q 'permissions' "$TMP/err"; } || die "group/other-accessible GnuPG home accepted"
H="$(mk_home pkfile)"; rm -rf "$H/private-keys-v1.d"; echo x > "$H/private-keys-v1.d"; run GNUPGHOME="$H"
{ (( RC != 0 )) && grep -q 'plain directory' "$TMP/err"; } || die "private-keys-v1.d as a file accepted"
H="$(mk_home stray)"; mkdir -p "$H/private-keys-v1.d"; echo x > "$H/private-keys-v1.d/ABCDEF.key"; run GNUPGHOME="$H"
{ (( RC != 0 )) && grep -q 'private key material' "$TMP/err"; } || die "stray private key file accepted"
H="$(mk_home secring)"; echo x > "$H/secring.gpg"; run GNUPGHOME="$H"; (( RC != 0 )) || die "legacy secring accepted"
H="$(mk_home corrupt)"; printf 'garbage-not-a-keybox' > "$H/pubring.kbx"; run GNUPGHOME="$H"; (( RC != 0 )) || die "corrupt keyring accepted"
no_dump_started || die "dump started with an unusable keyring"
if (( EUID != 0 )); then
  H="$(mk_home unreadable)"; mkdir -p "$H/private-keys-v1.d"; chmod 000 "$H/private-keys-v1.d"; run GNUPGHOME="$H"
  { (( RC != 0 )) && grep -q 'unreadable' "$TMP/err"; } || die "unreadable private-keys-v1.d accepted"
  chmod 700 "$H/private-keys-v1.d"
  t "5b. missing/invalid/unreadable/over-permissive keyrings all fail closed"
else
  skip "unreadable private-keys-v1.d (chmod 000) cannot be simulated as root; it runs when the suite is executed as an unprivileged user (CI does)"
  t "5b. missing/invalid/over-permissive/corrupt keyrings fail closed"
fi

# ================================================================ 6. dump / inventory failure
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
t "6. dump/inventory failure: non-zero exit, FAILED record, no archive, healthy backups untouched"

# ================================================================ 7. encryption failure, 8. checksum failure, 9. disk
run MOCK_GPG_FAIL=1
(( RC != 0 )) || die "encryption failure must exit non-zero"
[[ "$(json "$(latest_failed)/status.json" "d['status']")" == FAILED ]] || die "status after encryption failure"
if find "$TMP/backups" -name '*.partial' | grep -q .; then die "partial encrypted file left behind"; fi
t "7. encryption failure: FAILED record, no partial artifact"
COUNT_BEFORE="$(backup_dirs staging | wc -l)"
run MOCK_SHA_FAIL=1
(( RC != 0 )) || die "checksum failure must exit non-zero"
[[ -z "$(work_dirs)" && "$(backup_dirs staging | wc -l)" == "$COUNT_BEFORE" ]] || die "state after checksum failure"
[[ "$(json "$(latest_failed)/status.json" "d['status']")" == FAILED ]] || die "status after checksum failure"
t "8. checksum verification failure: nothing published, FAILED record"
: > "$DOCKER_ARGS_LOG"
run MIN_FREE_KB=999999999999999
{ (( RC != 0 )) && grep -q 'free disk space' "$TMP/err"; } || die "low disk space must fail"
no_dump_started || die "dump started despite insufficient space"
run MIN_FREE_KB=abc; (( RC != 0 )) || die "non-numeric MIN_FREE_KB accepted"
t "9. insufficient disk space: fails before any dump; invalid threshold rejected"

# ================================================================ 10. lock held by the run and by its children; concurrency
PREV=(); while IFS= read -r d; do PREV+=("$d"); done < <(backup_dirs staging)
prev_hash() { for d in "${PREV[@]}"; do tree_hash "$d"; done | sha256sum | cut -d' ' -f1; }
PH="$(prev_hash)"
start_bg run11 6
! lock_free || die "execution lock must be held while a backup runs"
WD="$(work_dirs | head -1)"
for _ in 1 2 3 4 5; do
  [[ "$(json "$WD/status.json" "d['status']+'/'+d['local']['status']+'/'+d['result']")" == PENDING/PENDING/IN_PROGRESS ]] || die "in-progress status"
  sleep 0.1
done
WH="$(tree_hash "$WD")"
run
{ (( RC != 0 )) && grep -q 'already running' "$TMP/err"; } || die "concurrent staging backup must be refused"
[[ -d "$WD" && "$(tree_hash "$WD")" == "$WH" ]] || die "a concurrent invocation touched the active work directory"
run ENVIRONMENT=production MONGO_CONTAINER=synthetic-mongo
(( RC == 0 )) || die "production must not be blocked by a staging lock"
wait_for "[[ -f '$TMP/run11.rc' ]]" || die "background backup did not finish"
[[ "$(cat "$TMP/run11.rc")" == 0 ]] || die "background backup failed"
lock_free || die "lock must be released after a normal run"
t "10. lock is held during a run; a concurrent run is refused without touching the active work dir; the other environment is unaffected; status stays valid JSON while running"

# ================================================================ 11. SIGTERM / SIGINT / SIGHUP: children terminated and reaped
interrupt_test() { # <signal> <expected-exit>
  local sig="$1" want="$2" tag="sig$1"
  start_bg "$tag" 60
  ! lock_free || die "lock not held before $sig"
  kill "-$sig" "$(cat "$TMP/$tag.pid")"
  wait_for "[[ -f '$TMP/$tag.rc' ]]" || die "run did not exit after $sig"
  [[ "$(cat "$TMP/$tag.rc")" == "$want" ]] || die "$sig exit code: $(cat "$TMP/$tag.rc")"
  # shellcheck disable=SC2046
  all_stopped $(pids_of "$tag") || die "child processes survived $sig"
  lock_free || die "lock still held after $sig"
  [[ -z "$(work_dirs)" ]] || die "work directory left after $sig"
  if find "$TMP/backups" -name '*.partial' | grep -q .; then die "partial file left after $sig"; fi
  FAILED="$(latest_failed)"
  grep -q 'interrupted by signal' "$FAILED/status.json" || die "interruption not recorded ($sig)"
  [[ "$(json "$FAILED/status.json" "d['status']")" == FAILED ]] || die "interrupted status ($sig)"
  [[ "$(prev_hash)" == "$PH" ]] || die "healthy backup changed after $sig"
}
interrupt_test TERM 143
interrupt_test INT 130
interrupt_test HUP 129
t "11. SIGTERM/SIGINT/SIGHUP mid-dump: docker client, sleep child and gpg all terminated and reaped, lock released, FAILED record, healthy backups unchanged"

quiesce_agents
# ================================================================ 12. SIGKILL of the parent while children are active
start_bg kill1 60
# shellcheck disable=SC2046
set -- $(pids_of kill1)
kill -KILL "$(cat "$TMP/kill1.pid")"
wait_for "[[ -f '$TMP/kill1.rc' ]]" || die "killed parent not reaped"
pid_running "$(cat "$1")" || die "SIGKILL of the parent unexpectedly killed the docker client (the premise of this test)"
! lock_free || die "lock must stay held while descendants of a SIGKILLed run are alive"
STALE_KILL="$(work_dirs | head -1)"; [[ -d "$STALE_KILL" ]] || die "work dir should remain after SIGKILL"
SH="$(tree_hash "$STALE_KILL")"
run
{ (( RC != 0 )) && grep -q 'already running' "$TMP/err"; } || die "new invocation must refuse while old descendants live"
[[ -d "$STALE_KILL" && "$(tree_hash "$STALE_KILL")" == "$SH" ]] || die "new invocation moved/modified a work dir whose writers are still alive"
[[ "$(prev_hash)" == "$PH" ]] || die "healthy backup changed while descendants were alive"
kill -TERM "$(cat "$1")"        # let the orphaned pipeline end
# shellcheck disable=SC2046
wait_for "all_stopped $(pids_of kill1) && lock_free" || die "orphaned descendants did not stop"
run
(( RC == 0 )) || die "next run after the descendants ended must succeed (rc=$RC)"
REC="$(find "$TMP/backups/failed/staging" -maxdepth 1 -name "$(basename "$STALE_KILL" | sed 's/^\.work-staging-//')-interrupted*" | head -1)"
[[ -n "$REC" && ! -e "$STALE_KILL" ]] || die "stale work dir not recovered after descendants ended"
if find "$REC" -name '*.partial' -o -name 'mongo.archive.gz.gpg' | grep -q .; then die "recovered record kept encrypted artifacts"; fi
[[ "$(json "$REC/status.json" "d['status']")" == FAILED ]] || die "recovered status"
[[ "$(prev_hash)" == "$PH" ]] || die "healthy backup changed by recovery"
N1="$(find "$TMP/backups/failed/staging" -maxdepth 1 -name '*-interrupted*' | wc -l)"
run; (( RC == 0 )) || die "idempotent rerun"
[[ "$(find "$TMP/backups/failed/staging" -maxdepth 1 -name '*-interrupted*' | wc -l)" == "$N1" ]] || die "recovery is not idempotent"
t "12. SIGKILL of the parent: descendants keep the lock, a new run refuses and leaves everything untouched; after they stop, recovery is safe and idempotent; healthy backups unchanged"

quiesce_agents
# ================================================================ 13. /proc scan: REAL processes, no process-age rule
snap() { { (cd "$1" && find . -printf '%p %y %s %m %u %T@\n' | sort); tree_hash "$1"; } | sha256sum | cut -d' ' -f1; }
new_stale() { local d; d="$TMP/backups/.work-staging-$(date -u +%Y%m%dT%H%M%SZ)-$1"; mkdir -m 700 "$d"; printf partial > "$d/mongo.archive.gz.gpg.partial"; printf '%s' "$d"; }
stop_pid() { kill -KILL "$1" 2>/dev/null || true; wait_for "! pid_running $1" || die "process $1 did not stop"; }
for forbidden in btime starttime older 'started <'; do
  if grep -q -- "$forbidden" "$ROOT/scripts/backup/lib/scan-workdir.py" "$ROOT/scripts/backup/backup-mongo.sh"; then die "process-age logic ('$forbidden') must not exist"; fi
done
# 13a: opener STARTED BEFORE the directory exists, opens a file inside it AFTERWARDS
STALE="$TMP/backups/.work-staging-$(date -u +%Y%m%dT%H%M%SZ)-aaaaaaaa"
rm -f "$TMP/trigger" "$TMP/opener.ready" "$TMP/opener.pid"
bash -c 'echo $$ > "$4"; while [[ ! -e "$1" ]]; do sleep 0.1; done; exec 7>>"$2/mongo.archive.gz.gpg.partial"; : > "$3"; exec sleep 120' _ "$TMP/trigger" "$STALE" "$TMP/opener.ready" "$TMP/opener.pid" 9>&- &
wait_for "[[ -s '$TMP/opener.pid' ]]" || die "opener did not start"
sleep 1.2   # the opener is now strictly OLDER than the directory
mkdir -m 700 "$STALE"; printf partial > "$STALE/mongo.archive.gz.gpg.partial"
: > "$TMP/trigger"; wait_for "[[ -e '$TMP/opener.ready' ]]" || die "opener did not open the file"
lock_free || die "precondition: the opener must not hold the execution lock"
SN="$(snap "$STALE")"; : > "$DOCKER_ARGS_LOG"
run
{ (( RC == 3 )) && grep -q 'IN_USE' "$TMP/err"; } || die "13a: a process older than the work dir that opened a file inside it must be detected (rc=$RC)"
{ [[ -d "$STALE" ]] && [[ "$(snap "$STALE")" == "$SN" ]]; } || die "13a: work dir content/metadata changed by a refused recovery"
no_dump_started || die "13a: a backup started although recovery was refused"
[[ "$(prev_hash)" == "$PH" ]] || die "13a: healthy backup changed"
# 13b: the file is deleted while still open -> still IN_USE (deleted descriptors are handled)
rm -f "$STALE/mongo.archive.gz.gpg.partial"; SN="$(snap "$STALE")"
run; { (( RC == 3 )) && grep -q 'IN_USE' "$TMP/err"; } || die "13b: deleted-but-open file must still count as IN_USE (rc=$RC)"
[[ "$(snap "$STALE")" == "$SN" ]] || die "13b: work dir changed"
stop_pid "$(cat "$TMP/opener.pid")"
# the sleep child of the opener may outlive it for a moment; wait until nothing holds the directory
wait_for "python3 '$ROOT/scripts/backup/lib/scan-workdir.py' '$STALE' 2>/dev/null" || die "scanner never reported the directory as unused"
run; (( RC == 0 )) || die "13: recovery after the writer ended (rc=$RC)"
[[ ! -e "$STALE" ]] || die "13: stale dir not recovered once unused"
t "13. REAL processes: a process OLDER than the work dir that opens a file in it later is detected (also when the file is deleted); refused recovery leaves content and metadata byte-identical, starts no backup; recovers once the writer is gone"

# 13c: REAL kernel permission failure: a same-user non-dumpable process (as gpg makes itself) is uninspectable -> INCONCLUSIVE
STALE="$(new_stale bbbbbbbb)"; rm -f "$TMP/nd.pid"
python3 -c 'import ctypes, os, sys, time; ctypes.CDLL(None).prctl(4, 0, 0, 0, 0); open(sys.argv[1], "w").write(str(os.getpid())); time.sleep(120)' "$TMP/nd.pid" 9>&- &
wait_for "[[ -s '$TMP/nd.pid' ]]" || die "non-dumpable process did not start"
sleep 0.3
if ls "/proc/$(cat "$TMP/nd.pid")/fd" >/dev/null 2>&1; then
  skip "13c: this kernel allows reading /proc/<pid>/fd of a non-dumpable same-user process; real INCONCLUSIVE case not reproducible here (see 13d for the injected variant)"
else
  SN="$(snap "$STALE")"; : > "$DOCKER_ARGS_LOG"
  run
  { (( RC == 3 )) && grep -q 'INCONCLUSIVE' "$TMP/err"; } || die "13c: an uninspectable same-user process must make recovery INCONCLUSIVE (rc=$RC)"
  [[ "$(snap "$STALE")" == "$SN" ]] || die "13c: work dir changed"
  no_dump_started || die "13c: a backup started"
  t "13c. REAL kernel permission failure (non-dumpable same-user process): INCONCLUSIVE, exit 3, directory byte-identical, no backup started"
fi
stop_pid "$(cat "$TMP/nd.pid")"
# 13d: unrelated processes are NOT misclassified (same-user readable process elsewhere; foreign-uid processes excluded)
sleep 120 9>&- & UNREL=$!
SCAN_ERR="$(python3 "$ROOT/scripts/backup/lib/scan-workdir.py" "$STALE" 2>&1 >/dev/null)" && SCAN_RC=0 || SCAN_RC=$?
(( SCAN_RC == 0 )) || die "13d: an unrelated same-user process made the scan fail (rc=$SCAN_RC: $SCAN_ERR)"
if [[ -n "$(ps -eo uid= | awk -v me="$(id -u)" '$1 != me' | head -1)" ]]; then
  grep -Eq 'excluded_foreign=[1-9]' <<<"$SCAN_ERR" || die "13d: foreign-user processes should be excluded by the access-control boundary: $SCAN_ERR"
  t "13d. REAL: an unrelated same-user process is not a writer; processes of other users are excluded by the access-control boundary (scan: $SCAN_ERR)"
else
  skip "13d: no process of another user is visible here, so the foreign-user exclusion cannot be exercised"
  t "13d. REAL: an unrelated same-user process is not classified as a writer"
fi
stop_pid "$UNREL"
run; (( RC == 0 )) || die "13d: clean recovery failed"

# ================================================================ 13e. scanner boundary failure INJECTION (simulated; production decision logic runs unchanged)
inject_scanner() { # inject_scanner <name> <python-body> ; sets INJ to the copy's script path
  INJ="$(mkcopy "$FPR" "$1")"; printf '%s\n' "$2" > "$(dirname "$INJ")/lib/scan-workdir.py"; chmod 644 "$(dirname "$INJ")/lib/scan-workdir.py"
}
check_injected() { # <name> <python-body> <expected-rc> <expected-text|-> <expect-recovered>
  local d SNP
  inject_scanner "$1" "$2"
  d="$(new_stale "c$(printf '%07d' "$RANDOM")")"; SNP="$(snap "$d")"; : > "$DOCKER_ARGS_LOG"
  local save="$RUN_SCRIPT"; RUN_SCRIPT="$INJ"; run; RUN_SCRIPT="$save"
  if [[ "$5" == yes ]]; then
    (( RC == 0 )) && [[ ! -e "$d" ]] || die "13e[$1]: scanner UNUSED must allow recovery (rc=$RC)"
  else
    { (( RC == 3 )) && grep -q "$4" "$TMP/err"; } || die "13e[$1]: expected exit 3 with '$4' (rc=$RC)"
    { [[ -d "$d" ]] && [[ "$(snap "$d")" == "$SNP" ]]; } || die "13e[$1]: directory changed"
    no_dump_started || die "13e[$1]: a backup started"
    rm -rf "$d"
  fi
}
check_injected inj-inconclusive 'import sys; sys.exit(11)' 3 INCONCLUSIVE no
check_injected inj-in-use 'import sys; sys.exit(10)' 3 'IN_USE' no
check_injected inj-unexpected-code 'import sys; sys.exit(99)' 3 INCONCLUSIVE no
check_injected inj-crash 'raise RuntimeError("boom")' 3 INCONCLUSIVE no
check_injected inj-killed 'import os, signal; os.kill(os.getpid(), signal.SIGKILL)' 3 INCONCLUSIVE no
check_injected inj-garbage-output 'print("UNUSED"); import sys; sys.exit(7)' 3 INCONCLUSIVE no
check_injected inj-unused 'import sys; sys.exit(0)' 0 - yes
t "13e. SIMULATED scanner failures (stub scanner behind the production decision logic): INCONCLUSIVE/IN_USE/unexpected code/crash/SIGKILL/garbage all refuse with exit 3 and leave the dir byte-identical; only exit 0 (UNUSED) allows recovery"
SAVE="$RUN_SCRIPT"; RUN_SCRIPT="$(mkcopy "$FPR" lib-missing)"; rm -f "$(dirname "$RUN_SCRIPT")/lib/scan-workdir.py"
run; { (( RC == 1 )) && grep -q 'missing helper' "$TMP/err"; } || die "missing helper file must stop the run"
RUN_SCRIPT="$(mkcopy "$FPR" lib-writable)"; chmod 666 "$(dirname "$RUN_SCRIPT")/lib/scan-workdir.py"
run; { (( RC == 1 )) && grep -q 'writable by others' "$TMP/err"; } || die "group/world-writable helper must stop the run"
RUN_SCRIPT="$SAVE"
t "13f. helper library integrity: missing or world-writable helper files stop the run"

# ================================================================ 14. recovery refuses unsafe objects
mkdir -p "$TMP/victim"; echo keep > "$TMP/victim/file"
ln -s "$TMP/victim" "$TMP/backups/.work-staging-20210202T000000Z-bbbbbbbb"
run; { (( RC == 3 )) && grep -q 'not a plain directory' "$TMP/err"; } || die "symlinked work dir must be refused"
[[ "$(cat "$TMP/victim/file")" == keep ]] || die "symlink target was modified"
rm -f "$TMP/backups/.work-staging-20210202T000000Z-bbbbbbbb"
: > "$TMP/backups/.work-staging-20210303T000000Z-cccccccc"
run; { (( RC == 3 )) && grep -q 'not a plain directory' "$TMP/err"; } || die "regular file named like a work dir must be refused"
rm -f "$TMP/backups/.work-staging-20210303T000000Z-cccccccc"
[[ "$(prev_hash)" == "$PH" ]] || die "healthy backup changed"
t "14. recovery refuses symlinks and non-directories (nothing outside the work dir is ever touched)"

# ================================================================ A. process-group state (three-state, fail closed)
LIBSH="$ROOT/scripts/backup/lib/process-safety.sh"
gs() { ( hash -r; source "$LIBSH"; group_state "$1" ); }
REAL_PS="$(command -v ps)"
mkdir -p "$TMP/ps-exit1" "$TMP/ps-denied" "$TMP/ps-empty" "$TMP/ps-garbage" "$TMP/ps-nocanary" "$TMP/ps-fake" "$TMP/no-ps"
printf '#!/bin/sh\nexit 1\n' > "$TMP/ps-exit1/ps"
printf '#!/bin/sh\necho "ps: error: Operation not permitted" >&2\nexit 1\n' > "$TMP/ps-denied/ps"
printf '#!/bin/sh\nexit 0\n' > "$TMP/ps-empty/ps"
printf '#!/bin/sh\n%s "$@"\necho "this is not a process row at all"\n' "$REAL_PS" > "$TMP/ps-garbage/ps"
printf '#!/bin/sh\n%s "$@" | awk -v k="$CANARY_PID" '"'"'$1 != k'"'"'\n' "$REAL_PS" > "$TMP/ps-nocanary/ps"
printf '#!/bin/sh\n%s "$@"\n[ -s "$FAKE_PG_FILE" ] && echo "99999 $(cat "$FAKE_PG_FILE") S"\nexit 0\n' "$REAL_PS" > "$TMP/ps-fake/ps"
chmod 755 "$TMP"/ps-*/ps
mkgroup() { # starts `sleep` as the leader of its own process group; the parent python never reaps it
  rm -f "$TMP/grp.pid"
  python3 -c 'import os, subprocess, sys, time; p = subprocess.Popen(["sleep", "120"], preexec_fn=os.setpgrp, close_fds=False); open(sys.argv[1], "w").write(str(p.pid)); time.sleep(300)' "$TMP/grp.pid" 9>&- &
  GRP_PARENT=$!; wait_for "[[ -s '$TMP/grp.pid' ]]" || die "group did not start"; GRP="$(cat "$TMP/grp.pid")"
}
mkgroup
[[ "$(gs "$GRP")" == ALIVE ]] || die "A1: live group must be ALIVE"
for pathdir in ps-exit1 ps-denied ps-empty ps-garbage; do
  [[ "$( PATH="$TMP/$pathdir:$PATH" gs "$GRP")" == UNKNOWN ]] || die "A: $pathdir must give UNKNOWN even though the group is alive"
done
[[ "$( PATH="$TMP/no-ps" gs "$GRP")" == UNKNOWN ]] || die "A: missing ps must give UNKNOWN"
[[ "$( CANARY_PID=$$ PATH="$TMP/ps-nocanary:$PATH" gs "$GRP")" == UNKNOWN ]] || die "A: incomplete table (own PID missing) must give UNKNOWN"
[[ "$(gs abc)" == UNKNOWN && "$(gs 0)" == UNKNOWN && "$(gs '')" == UNKNOWN && "$(gs '-5')" == UNKNOWN ]] || die "A: invalid pgid must give UNKNOWN"
kill -KILL -- "-$GRP"; wait_for "[[ \"\$(gs $GRP)\" == DEAD ]]" || die "A: killed group (only an unreaped ZOMBIE left) must be DEAD"
[[ "$(awk '{print $3}' <<<"$(sed 's/.*) //' "/proc/$GRP/stat")")" == "$GRP" ]] || skip "zombie check: the zombie entry vanished early (kernel reaped it)"
# DEAD must require a VALID scan: the same dead group with a failing ps is UNKNOWN, never DEAD
[[ "$( PATH="$TMP/ps-exit1:$PATH" gs "$GRP")" == UNKNOWN ]] || die "A: dead group + failing ps must be UNKNOWN"
kill -KILL "$GRP_PARENT" 2>/dev/null || true
sleep 0.1 & NOGRP=$!; wait "$NOGRP" 2>/dev/null || true
[[ "$(gs "$NOGRP")" == DEAD ]] || die "A: a group with no members at all must be DEAD"
t "A. group_state: ALIVE (live), DEAD (stopped; zombie-only counts as dead; no members), UNKNOWN for failing/denied/missing/empty/garbage/incomplete ps and invalid pgid — the dead group with a failing ps is UNKNOWN, never DEAD"
mkgroup; echo "$GRP" > "$TMP/fake-pg"; kill -KILL -- "-$GRP"; wait_for "[[ \"\$(gs $GRP)\" == DEAD ]]" || die "setup"
[[ "$( FAKE_PG_FILE="$TMP/fake-pg" PATH="$TMP/ps-fake:$PATH" gs "$GRP")" == ALIVE ]] || die "A: an injected live member must be ALIVE"
kill -KILL "$GRP_PARENT" 2>/dev/null || true
( hash -r; source "$LIBSH"; verify_group_leader $$ ) && die "A: this shell is not a group leader of its own group"
python3 -c 'import os, subprocess, sys, time; p = subprocess.Popen(["sleep", "30"], preexec_fn=os.setpgrp); open(sys.argv[1], "w").write(str(p.pid)); time.sleep(30)' "$TMP/leader.pid" 9>&- &
LP=$!; wait_for "[[ -s '$TMP/leader.pid' ]]" || die "leader helper"
( hash -r; source "$LIBSH"; verify_group_leader "$(cat "$TMP/leader.pid")" ) || die "A: a real group leader must verify"
( hash -r; source "$LIBSH"; verify_group_leader "$LP" ) && die "A: a process in our own group must not verify as leader"
kill -KILL "$LP" "$(cat "$TMP/leader.pid")" 2>/dev/null || true
t "A2. verify_group_leader accepts only a process that leads its own, different group (\$! is never trusted blindly)"

# end-to-end: SIGTERM while the process table is unusable (UNKNOWN) or claims a live member (ALIVE) -> nothing is cleaned up
shorten() { local d; d="$(dirname "$1")"; sed -i 's/^TERM_GRACE_TICKS=50/TERM_GRACE_TICKS=4/; s/^KILL_GRACE_TICKS=30/KILL_GRACE_TICKS=3/' "$d/lib/process-safety.sh"; }
unsafe_case() { # <tag> <path-dir> <extra env...>
  local tag="$1" pdir="$2"; shift 2
  local save="$RUN_SCRIPT" cp; cp="$(mkcopy "$FPR" "short-$tag")"; shorten "$cp"; RUN_SCRIPT="$cp"
  local before_dirs; before_dirs="$(backup_dirs staging | wc -l)"
  start_bg "$tag" 60 PATH="$TMP/$pdir:$PATH" "$@"
  WD="$(work_dirs | head -1)"; printf 'must-survive' > "$WD/SHA256SUMS"
  if [[ "$tag" == alive ]]; then
    awk '{print $3}' <<<"$(sed 's/.*) //' "/proc/$(cat "$TMP/p-$tag/docker.pid")/stat")" > "$TMP/fake-pg-$tag"
  fi
  kill -TERM "$(cat "$TMP/$tag.pid")"
  wait_for "[[ -f '$TMP/$tag.rc' ]]" || die "$tag: run did not exit"
  RUN_SCRIPT="$save"
  [[ "$(cat "$TMP/$tag.rc")" == 4 ]] || die "$tag: expected exit 4 (unconfirmed termination), got $(cat "$TMP/$tag.rc")"
  [[ -d "$WD" && "$(cat "$WD/SHA256SUMS")" == must-survive ]] || die "$tag: cleanup touched the work directory although the process state was not DEAD"
  [[ "$(json "$WD/status.json" "d['result']")" == IN_PROGRESS ]] || die "$tag: status must be left untouched"
  [[ "$(backup_dirs staging | wc -l)" == "$before_dirs" ]] || die "$tag: something was published"
  ls "$TMP/backups"/.unresolved-staging-*.txt >/dev/null 2>&1 || die "$tag: no unresolved record written"
  if grep -rqF "$PW" "$TMP/backups"/.unresolved-staging-*.txt; then die "$tag: secret in the unresolved record"; fi
  grep -q 'UNKNOWN\|ALIVE' "$TMP/$tag.err" || die "$tag: diagnostic missing"
  UNSAFE_WD="$WD"
}
unsafe_case unknown ps-exit1
t "A3. SIGTERM while ps is unusable (UNKNOWN): exit 4, work dir/partial artifacts/status untouched, nothing published, unresolved record written (children really died: simulated scanner failure)"
# next normal run recovers it (the real scan proves it unused) and archives the unresolved record
run; (( RC == 0 )) || die "recovery after UNKNOWN case (rc=$RC)"
[[ ! -e "$UNSAFE_WD" ]] || die "work dir not recovered"
ls "$TMP/backups"/.unresolved-staging-*.txt >/dev/null 2>&1 && die "the unresolved record should move with the recovered directory"
unsafe_case alive ps-fake FAKE_PG_FILE="$TMP/fake-pg-alive"
t "A4. SIGTERM while the process table claims a live member (ALIVE, simulated): exit 4, nothing cleaned up or published"
run; (( RC == 0 )) || die "recovery after ALIVE case (rc=$RC)"
[[ ! -e "$UNSAFE_WD" ]] || die "work dir not recovered (alive case)"

# ================================================================ C. lock inheritance through the REAL process chain; lock-loss defence in depth
fd9_ok() { # fd 9 of <pid> must be the lock file and must NOT be close-on-exec
  local l fl; l="$(readlink "/proc/$1/fd/9" 2>/dev/null)" || return 1
  [[ "$l" == "$(readlink -f "$LOCKFILE")" ]] || return 1
  fl="$(awk '/^flags:/ {print $2}' "/proc/$1/fdinfo/9")"; (( (8#$fl & 02000000) == 0 ))
}
start_bg chain 60
for f in docker sleep gpg; do fd9_ok "$(cat "$TMP/p-chain/$f.pid")" || die "C: $f does not inherit the lock descriptor"; done
python3 - "$(cat "$TMP/p-chain/docker.pid")" <<'PY' || die "C: parent chain"
import sys
ppid = int(open('/proc/%s/stat' % sys.argv[1]).read().rsplit(')', 1)[1].split()[1])
assert ppid > 1
PY
kill -TERM "$(cat "$TMP/chain.pid")"; wait_for "[[ -f '$TMP/chain.rc' ]]" || die "chain run did not exit"; lock_free || die "lock must be free after the chain ended"
t "C1. REAL chain (shell step, fake docker client, sleep child, REAL gpg): every member inherits fd 9 = the lock file and it is not close-on-exec"
# lock loss: every writer closed the lock fd, the parent AND the group leader are SIGKILLed -> lock is free,
# but the writers still hold the work dir's diagnostics file open -> the scan refuses recovery
start_bg lost 60 MOCK_CLOSE_LOCK_FD=1
for f in docker gpg; do if fd9_ok "$(cat "$TMP/p-lost/$f.pid")"; then die "C2 precondition: $f still holds the lock fd"; fi; done
DK="$(cat "$TMP/p-lost/docker.pid")"; LEADER="$(awk '{print $2}' <<<"$(sed 's/.*) //' "/proc/$DK/stat")")"
kill -KILL "$(cat "$TMP/lost.pid")" "$LEADER"
# The pipeline's bash wrapper subshells (e.g. the one running the gpg function) also inherit fd 9 and live as long as
# their child does - extra protection. To simulate TOTAL lock loss, kill those bash holders too; the writers themselves
# (fake docker client, sleep, real gpg) already closed fd 9 and stay alive.
for p in /proc/[0-9]*; do
  if [[ "$(readlink "$p/fd/9" 2>/dev/null)" == "$(readlink -f "$LOCKFILE")" ]]; then kill -KILL "${p#/proc/}" 2>/dev/null || true; fi
done
wait_for "lock_free" || die "C2 precondition: the lock should be free once only lock-less writers remain"
pid_running "$DK" || die "C2 precondition: the writer must still be alive"
WDL="$(work_dirs | head -1)"; SNL="$(snap "$WDL")"; : > "$DOCKER_ARGS_LOG"
run
{ (( RC == 3 )) && grep -q 'IN_USE' "$TMP/err"; } || die "C2: with the lock lost, the scan must still refuse recovery (rc=$RC)"
[[ "$(snap "$WDL")" == "$SNL" ]] || die "C2: work dir changed"
no_dump_started || die "C2: a backup started"
[[ "$(prev_hash)" == "$PH" ]] || die "C2: healthy backup changed"
for f in "$TMP"/p-lost/*.pid; do stop_pid "$(cat "$f")"; done
wait_for "python3 '$ROOT/scripts/backup/lib/scan-workdir.py' '$WDL' 2>/dev/null" || die "C2: writers did not release the work dir"
run; (( RC == 0 )) || die "C2: recovery after the writers ended (rc=$RC)"
t "C2. LOCK LOSS (writers closed fd 9, parent and leader SIGKILLed): the lock is free but the independent /proc scan still refuses recovery (IN_USE, exit 3, byte-identical); safe recovery once the writers stop"

# lock acquisition / directory boundary failures are fail closed
: > "$DOCKER_ARGS_LOG"
rm -f "$LOCKFILE"; chmod 500 "$TMP/backups/.locks"
run; { (( RC != 0 )) && grep -q 'cannot open the execution lock' "$TMP/err"; } || die "unwritable lock dir must stop the run"
chmod 700 "$TMP/backups/.locks"
mv "$TMP/backups/.locks" "$TMP/backups/.locks.bak"; : > "$TMP/backups/.locks"
run; (( RC != 0 )) || die "a lock path that is a file must stop the run"
rm -f "$TMP/backups/.locks"; mv "$TMP/backups/.locks.bak" "$TMP/backups/.locks"
chmod 755 "$TMP/backups"; run; { (( RC != 0 )) && grep -q 'must not be accessible' "$TMP/err"; } || die "a group/other-accessible base directory must stop the run"
chmod 700 "$TMP/backups"
no_dump_started || die "a dump started although the lock/boundary checks failed"
run; (( RC == 0 )) || die "normal run after restoring permissions (rc=$RC)"
t "C3. lock acquisition and directory-boundary failures (unwritable lock dir, lock path is a file, over-permissive base dir) fail closed before any dump"

# ================================================================ 15. status transitions, remote PENDING, no plaintext, no secrets
D2="$(backup_dirs staging | tail -1)"
"$VERIFY" "$D2" >/dev/null || die "verify after reruns"
for d in $(backup_dirs staging) $(backup_dirs production); do
  [[ "$(json "$d/status.json" "d['status']")" == PENDING && "$(json "$d/status.json" "d['local']['status']")" == SUCCESS ]] || die "status must be PENDING/local SUCCESS"
  [[ "$(json "$d/status.json" "d['destinations']")" == "{'parspack_cloud_storage': 'PENDING', 'google_drive': 'PENDING'}" ]] || die "remote destinations must be PENDING"
done
t "15. status.json: local SUCCESS + LOCAL_COMPLETE with overall PENDING; remote destinations PENDING; never SUCCESS/PARTIAL locally"
if grep -rl 'SYNTHETIC-MONGO-ARCHIVE' "$TMP/backups" >/dev/null 2>&1; then die "plaintext dump found under the backup tree"; fi
UNEXPECTED="$(find "$TMP/backups" -type f ! -name mongo.archive.gz.gpg ! -name manifest.json ! -name status.json ! -name databases.json ! -name SHA256SUMS ! -name diagnostics.log ! -name unresolved.txt ! -name '*.lock' | head -3)"
[[ -z "$UNEXPECTED" ]] || die "unexpected files: $UNEXPECTED"
t "16. no plaintext dump anywhere and only expected artifact files exist"
run MOCK_DUMP_FAIL=1; run MOCK_MONGOSH_FAIL=1
if grep -F "$PW" "$TMP/all-output.log" >/dev/null; then die "password appeared in script output"; fi
if grep -F "$PW" "$DOCKER_ARGS_LOG" >/dev/null; then die "password appeared in Docker argv"; fi
if grep -rF "$PW" "$TMP/backups" >/dev/null 2>&1; then die "password stored in backup tree"; fi
if grep -rE 'BEGIN PGP (PRIVATE|SECRET)' "$TMP/backups" >/dev/null 2>&1; then die "private key material in backup tree"; fi
grep -rq '\*\*\*' "$TMP/backups/failed/staging" || die "masked diagnostics expected in a failure record"
t "17. password never in output, Docker argv, manifests or failure records (diagnostics masked)"

# ================================================================ 18. failed attempts never alter healthy backups
HB="$(backup_dirs staging | head -1)"; HASH_BEFORE="$(tree_hash "$HB")"; ALL_BEFORE="$(backup_dirs staging | wc -l)"
run MOCK_DUMP_FAIL=1; (( RC != 0 )) || die "expected failure"
run MOCK_GPG_FAIL=1; (( RC != 0 )) || die "expected failure"
{ [[ "$(tree_hash "$HB")" == "$HASH_BEFORE" ]] && [[ "$(backup_dirs staging | wc -l)" == "$ALL_BEFORE" ]]; } || die "failed runs altered healthy backups"
run; (( RC == 0 )) || die "rerun after failures"
{ [[ "$(tree_hash "$HB")" == "$HASH_BEFORE" ]] && [[ "$(backup_dirs staging | wc -l)" == "$((ALL_BEFORE+1))" ]]; } || die "rerun must add a new backup and keep the old one byte-identical"
t "18. failed attempts never alter a healthy backup; the rerun publishes a new, separate one"

# ================================================================ extra guardrails
run ENVIRONMENT=production MONGO_CONTAINER=synthetic-staging-mongo; (( RC != 0 )) || die "production->staging container accepted"
run MONGO_CONTAINER=synthetic-mongo; (( RC != 0 )) || die "staging->non-staging container accepted"
run MONGO_HOSTS='bad host:1'; (( RC != 0 )) || die "bad MONGO_HOSTS accepted"
run MONGO_RS='rs0;x'; (( RC != 0 )) || die "bad MONGO_RS accepted"
run MONGO_CONTAINER=; (( RC != 0 )) || die "missing container accepted"
run ENVIRONMENT=dev; (( RC == 2 )) || die "invalid environment must exit 2"
t "19. cross-environment container guard, host/replica-set validation, required config"
printf 'MONGO_BACKUP_USER=test_backup\nMONGO_BACKUP_PASSWORD=%s\nEVIL=$(touch %s/pwned)\n' "$PW" "$TMP" > "$TMP/secrets/mongo.env"; chmod 600 "$TMP/secrets/mongo.env"
run; (( RC == 0 )) || die "secrets file with extra lines should still work"
[[ ! -e "$TMP/pwned" ]] || die "secrets file content was executed"
write_secrets; chmod 644 "$TMP/secrets/mongo.env"; run; (( RC != 0 )) || die "permissive secrets accepted"; chmod 600 "$TMP/secrets/mongo.env"
t "20. secrets file is parsed, never executed; permissive permissions rejected"
D3="$(backup_dirs staging | tail -1)"
echo stray > "$D3/dump.archive"; if "$VERIFY" "$D3" >/dev/null 2>&1; then die "stray file not detected"; fi; rm -f "$D3/dump.archive"
if EXPECTED_GPG_FINGERPRINT=0123456789ABCDEF0123456789ABCDEF01234567 "$VERIFY" "$D3" >/dev/null 2>&1; then die "fingerprint pin ignored"; fi
"$VERIFY" "$D3" >/dev/null || die "verify should pass again"
printf 'tamper\n' >> "$D3/mongo.archive.gz.gpg"; if "$VERIFY" "$D3" >/dev/null 2>&1; then die "tamper was not detected"; fi
t "21. verify detects tampering, stray files and fingerprint mismatch"

echo "BACKUP TEST RESULT: PASS ($PASS test groups, $SKIPS skipped)"
