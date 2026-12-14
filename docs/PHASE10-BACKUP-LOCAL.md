# Phase 10.1 — Local MongoDB Backup (script `backup-mongo.sh` v10.1.2)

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

## GPG recipient verification
- `GPG_RECIPIENT` must be the **full 40-hex fingerprint**. UIDs, short IDs and wrong lengths are rejected.
- It must equal `GPG_EXPECTED_FINGERPRINT`, which defaults to the approved fingerprint `43F38F65C7022C9AA187DCFCCFF200A452586EB0`. A different value prints a NOTE (tests only).
- The key must exist, the fingerprint must be the **primary** key's, and it must not be revoked, expired, disabled or invalid, and must have a usable encryption key.
- The script refuses to run if a **private** key for the recipient exists on the host (`BACKUP_ALLOW_LOCAL_SECRET_KEY=1` exists for tests; it is recorded in the manifest).
- gpg runs with `--no-options` (no `encrypt-to`/default recipients from config), no key lookup, no default recipient.
- `--trust-model always` is **kept on purpose**: identity is pinned by the verified full fingerprint, and gpg still rejects revoked/expired keys. Removing it would require editing ownertrust in the host keyring.
- After encryption the packets are checked: exactly one recipient, matching the verified key.

## Runtime configuration
| Variable | Meaning |
|---|---|
| `ENVIRONMENT` | `production` or `staging` (anything else: exit 2) |
| `MONGO_CONTAINER` | `storefront-mongo` (production) / `staging-mongo` (staging). Production refuses a name containing `staging`; staging requires it. |
| `BACKUP_SECRETS_FILE` | regular file, owned by the running user, no group/other permissions, with `MONGO_BACKUP_USER` and `MONGO_BACKUP_PASSWORD`. It is **parsed, not executed**. |
| `GPG_RECIPIENT` | full fingerprint (see above) |
| `BACKUP_BASE_DIR` | absolute path, default `/opt/storefront/backups` |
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

## Failure handling
Exit codes: `2` invalid `ENVIRONMENT`; `1` any other failure; `130`/`143` interrupted. On failure or SIGINT/SIGTERM the run's own work directory becomes a `failed/` record; nothing else is touched, so healthy backups are never deleted. A directory left by SIGKILL/power loss is recovered on the next run (the lock proves it is not active). Failures before the work directory exists (bad config) leave no record. If `docker exec` is killed, the in-container `mongodump` ends on its next write (broken pipe); its temp config is removed by the container shell trap.

## Verification and tests
```bash
bash scripts/backup/test-backup-mongo.sh           # synthetic; includes ShellCheck when installed
bash scripts/backup/verify-local-backup.sh <dir>   # offline consistency check (EXPECTED_GPG_FINGERPRINT optional)
```
The tests never contact MongoDB or use real secrets. They cover success, encryption, invalid/missing/expired keys, private key on host, dump/inventory/encryption/checksum failure, low disk, concurrency, SIGTERM, stale work dir, status transitions, remote PENDING, no plaintext, no secrets in output, and rerun after failure.

## Limits
- One physical disk: local files are not an independent copy (R-07).
- Losing the private key makes every backup unrecoverable (R-09).
- Upload, scheduling, retention, restore, config/image backup need separate implementation and approval.
