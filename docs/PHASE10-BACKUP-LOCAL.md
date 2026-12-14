# Phase 10.1 — Local MongoDB Backup (script `backup-mongo.sh` v10.1.3)

**Status:** implemented and tested with synthetic data only (fake Docker + ephemeral GPG keys).
**Not deployed. Never run on the VPS, Staging or Production.** Every VPS step needs separate approval.

## What it does
1. Validates configuration, the secrets file, the container name, the GPG key and free disk space.
2. Takes a per-environment lock (`flock`). A second run for the same environment is refused.
3. Lists databases (connection, authentication and replica-set check).
4. Streams `mongodump --archive --gzip --oplog` (full replica set, no `--db`/`--collection`) straight into GPG. **Plaintext never touches disk.**
5. Checks the archive has exactly one recipient: the verified key.
6. Writes `manifest.json`, `status.json`, `databases.json`, `SHA256SUMS`, re-verifies the checksums, then publishes the directory with one atomic rename.

## What it does NOT do
Upload (ParsPack S3 / Google Drive), upload verification, retry queue, remote retention, scheduling (no cron/timer), alerting, restore, config backup, image backup. Content validity of the dump is **not** proven until a restore rehearsal passes.

## GPG recipient pinning (no override)
- The approved fingerprint `43F38F65C7022C9AA187DCFCCFF200A452586EB0` is a constant **inside the script**. It is the only trust anchor.
- `GPG_RECIPIENT` must be a full 40-hex fingerprint and must equal that constant. Any mismatch is a **hard failure before any database access**. Short IDs, UIDs and malformed values are rejected. There is no `GPG_EXPECTED_FINGERPRINT`, no test flag and no environment switch.
- The key must exist, the fingerprint must be the **primary** key's, the key must not be revoked/expired/disabled/invalid, and it must have a usable encryption key. No fallback to another key.
- gpg runs with `--no-options` (no `encrypt-to`/default recipient from config), no key lookup, no autostart.
- After encryption the packets are checked: exactly one recipient, matching the verified key.
- `--trust-model always` is kept **only because** of the pin above: identity is fixed by the full fingerprint, revoked/expired keys are still refused, and the alternative would be editing ownertrust in the host keyring (a host change that needs separate approval).
- Tool names (`docker`, `gpg`, `python3`) and the lock directory are fixed; run with a trusted `PATH`.

### Test-only isolation
Tests need ephemeral keys. The harness (`test-backup-mongo.sh`) writes a **temporary copy** of the script in which exactly one line (the pinned constant) is rewritten, and asserts the copy differs in that one line only. Production code has no test mode. The real script is also run against the ephemeral key and must refuse it, whatever environment variables are set (`NODE_ENV=test`, `TEST_MODE`, `CI`, …). Test keys and keyrings live only in a `mktemp` directory.

## Private-key protection (fail closed, no override)
The run stops unless the absence of private keys is **proven** for the keyring it uses (`GNUPGHOME`, default `~/.gnupg`):
1. the GnuPG home exists, is a real directory (not a symlink), is owned by the running user and has no group/other access;
2. `private-keys-v1.d` is absent, or a readable plain directory with **no entries**; no legacy `secring.gpg`;
3. `gpg --list-secret-keys` succeeds and lists no `sec`/`ssb` record — **for any key**, not only the recipient.

A missing, unreadable, corrupt or inconclusive keyring is a failure, not a pass. No environment variable disables it.
**Proves:** the keyring used for this run held no private key at check time. **Does not prove:** that no private key exists in other keyrings, hosts, backups or media, that the key was never exposed, or anything after the check. Keep the private key and passphrase off the VPS.

## Runtime configuration
| Variable | Meaning |
|---|---|
| `ENVIRONMENT` | `production` or `staging` (anything else: exit 2) |
| `MONGO_CONTAINER` | `storefront-mongo` (production) / `staging-mongo` (staging). Production refuses a name containing `staging`; staging requires it. |
| `BACKUP_SECRETS_FILE` | regular file, owned by the running user, no group/other permissions, with `MONGO_BACKUP_USER` and `MONGO_BACKUP_PASSWORD`. It is **parsed, not executed**. |
| `GPG_RECIPIENT` | must equal the approved full fingerprint |
| `GNUPGHOME` | keyring directory holding the **public** key only (see private-key protection) |
| `BACKUP_BASE_DIR` | absolute path, default `/opt/storefront/backups`; locks live in `<base>/.locks` (fixed) |
| `MIN_FREE_KB` | positive integer, default 1 GiB |
| `MONGO_HOSTS` / `MONGO_RS` | default `127.0.0.1:27017` / `rs0`; validated. Commands run **inside** the Mongo container through `docker exec`. |

Example (do not run on the VPS until approved):

```bash
ENVIRONMENT=staging MONGO_CONTAINER=staging-mongo \
BACKUP_SECRETS_FILE=/opt/storefront-staging/secrets/mongo.secrets.env \
GPG_RECIPIENT=43F38F65C7022C9AA187DCFCCFF200A452586EB0 \
  bash scripts/backup/backup-mongo.sh
```

The Mongo password never appears in argv, logs or output. Diagnostics from failed steps are masked before they are printed or stored.

## Output layout
```text
<BACKUP_BASE_DIR>/<environment>/<yyyy>/<mm>/<dd>/<backup-id>/
    mongo.archive.gz.gpg  databases.json  manifest.json  status.json  SHA256SUMS
<BACKUP_BASE_DIR>/failed/<environment>/<backup-id>/            (status.json, databases.json, diagnostics.log; never an archive)
<BACKUP_BASE_DIR>/failed/<environment>/<backup-id>-interrupted/ (recovered after a killed run)
<BACKUP_BASE_DIR>/.work-<environment>-<backup-id>/             (only while running)
```

## `status.json` (schema 2)
| Field | Values | Meaning |
|---|---|---|
| `status` | `PENDING`, `PARTIAL`, `SUCCESS`, `FAILED` | **Overall** backup. This script writes only `PENDING` or `FAILED`. `SUCCESS` needs both remote destinations verified (future component). |
| `result` | `IN_PROGRESS`, `LOCAL_COMPLETE`, `LOCAL_FAILED` | Local outcome; `LOCAL_COMPLETE` is also printed to stdout. |
| `local.status` | `PENDING` (running), `SUCCESS`, `FAILED` | Local dump + encryption state, with a message and completion time. |
| `destinations.*` | `PENDING` | ParsPack and Google Drive. Always `PENDING` here. |

A good local run ends with `status=PENDING`, `local.status=SUCCESS`, `result=LOCAL_COMPLETE`. Updates are atomic (write temp file, fsync, rename). **`LOCAL_COMPLETE` is not a complete backup.**

## Process lifecycle, signals and recovery
**Lock ownership.** A kernel `flock` on fd 9 (`.locks/<environment>.lock`). Every child inherits fd 9, so the lock stays held until the parent **and all descendants** (docker client, gpg, python) have exited — even if the parent is SIGKILLed. "Lock acquired" therefore means no earlier writer for that environment is running. Production and staging use separate locks.

**Process group.** Dump, encrypt and inventory steps run in their own process group (`set -m`). On SIGINT/SIGTERM/SIGHUP (exit 130/143/129) the whole group receives SIGTERM, then SIGKILL after 5 s, and the script **confirms every member is gone** (non-zombie check via `ps`) before it touches any file. If that cannot be confirmed, the work directory is left untouched (nothing is moved or deleted) and the run reports it. Only after confirmation is the run's own work directory turned into a `failed/` record; other directories are never touched, so healthy backups are never deleted.
A signal that arrives during a short foreground step (manifest, checksums) is handled when that step ends. A killed `docker exec` client does not stop in-container `mongodump` directly; it ends on its next write (broken pipe) and its temp config is removed by the container shell trap.

**SIGKILL.** SIGKILL kills only the targeted process. Its descendants may keep running and keep the lock. Consequences, all tested: a new run refuses ("already running") and does not move, delete or reuse anything; once the descendants end, the next run recovers the directory.

**Recovery protocol (never age-based, never PID-based).** Under the environment lock, for each `.work-<environment>-*`:
1. must be a plain directory (no symlink) owned by the running user;
2. an independent `/proc` scan must prove no process of this user has any file or cwd inside it (zombies ignored; processes that started before the directory's UTC creation time cannot be its writers and are skipped only if unreadable; any other unreadable process makes the result inconclusive);
3. only then known artifacts are removed, `status.json` becomes `FAILED`, and the directory moves to `failed/<environment>/<id>-interrupted[-N]`.
Otherwise the run **exits 3**, the directory is **preserved untouched** for manual inspection and no backup starts. Recovery is idempotent and never touches published backups.

**Exit codes:** `2` invalid `ENVIRONMENT`; `3` automatic recovery refused; `130`/`143`/`129` interrupted; `1` any other failure. Failures before the work directory exists (bad config) leave no record.
**Limits:** processes of other users are not scanned (run the backup as one dedicated user); a clock step could distort the temporal rule; the lock file lives in a directory only the backup user may write.

## Verification and tests
```bash
bash scripts/backup/test-backup-mongo.sh           # synthetic; includes ShellCheck when installed
bash scripts/backup/verify-local-backup.sh <dir>   # offline consistency check (EXPECTED_GPG_FINGERPRINT optional)
```
The tests never contact MongoDB or use real secrets or a real keyring. They cover: fingerprint pinning against the real script, env-var bypass attempts, missing/expired keys, private keys (approved or other), missing/corrupt/over-permissive/unreadable keyrings, dump/inventory/encryption/checksum failure, low disk, concurrency, SIGTERM/SIGINT/SIGHUP with child cleanup, SIGKILL with live descendants, recovery (live writer, symlink, idempotence), status transitions, remote PENDING, no plaintext, no secrets in output, and reruns after failure. One case (unreadable `private-keys-v1.d`) needs a non-root user and is skipped when the suite runs as root.

## Limits
- One physical disk: local files are not an independent copy (R-07).
- Losing the private key makes every backup unrecoverable (R-09).
- Upload, scheduling, retention, restore, config/image backup need separate implementation and approval.
