# Phase 10.1 — Local MongoDB Backup Implementation

**Status:** implementation package; synthetic tests only. Not deployed or executed on the VPS.

## Scope

- Separate `production` and `staging` full-replica-set dumps.
- `mongodump --archive --gzip --oplog` with no `--db`/`--collection` scope restriction.
- OpenPGP encryption to a configured public-key recipient. The private key must remain off the VPS.
- Local manifest, database inventory, SHA-256 checksums and status metadata.
- Per-environment `flock`, minimum-free-space guard, restrictive permissions and failed-run handling.
- Synthetic tests using a fake Docker executable and a temporary GPG key.

No cloud upload, `rclone`, scheduling, retention, image archiving, configuration backup, restore operation, package installation or VPS change is included.

## Runtime configuration

`backup-mongo.sh` requires:

- `ENVIRONMENT=production|staging`
- `MONGO_CONTAINER=storefront-mongo|staging-mongo`
- `BACKUP_SECRETS_FILE` pointing to the matching host-side Mongo secrets file
- `GPG_RECIPIENT` identifying an imported public key

Optional settings: `BACKUP_BASE_DIR` (default `/opt/storefront/backups`), `MIN_FREE_KB` (default 1 GiB), `MONGO_HOSTS` (default `127.0.0.1:27017`) and `MONGO_RS` (default `rs0`). The secrets file must have no group/other permissions and contain `MONGO_BACKUP_USER` and `MONGO_BACKUP_PASSWORD`.

Example invocation (not a VPS command to run until separately approved):

```bash
ENVIRONMENT=staging \
MONGO_CONTAINER=staging-mongo \
BACKUP_SECRETS_FILE=/opt/storefront-staging/secrets/mongo.secrets.env \
GPG_RECIPIENT='<PUBLIC_KEY_FINGERPRINT>' \
sudo --preserve-env=ENVIRONMENT,MONGO_CONTAINER,BACKUP_SECRETS_FILE,GPG_RECIPIENT \
  bash scripts/backup/backup-mongo.sh
```

The script stores the Mongo config only in the Mongo container's `/tmp` during the dump, via stdin; the Mongo password is not placed in process arguments or output. The temporary file is removed by a shell trap. `mongodump` output is streamed directly into GPG; the plaintext archive is not written to the VPS filesystem.

## Output layout

```text
<BACKUP_BASE_DIR>/
  <environment>/<yyyy>/<mm>/<dd>/<backup-id>/
    mongo.archive.gz.gpg
    databases.json
    manifest.json
    status.json
    SHA256SUMS
  failed/<environment>/<backup-id>/status.json
```

The status remains `PENDING` and both remote destinations remain `PENDING`: Phase 10.1 does not upload anything. This status is intentionally not called `SUCCESS` because the full Phase 10 acceptance criteria require two external destinations and a tested restore.

## Verification

```bash
bash scripts/backup/test-backup-mongo.sh
bash scripts/backup/verify-local-backup.sh <backup-directory>
```

The test uses synthetic data only. It does not connect to MongoDB, read real secrets, write to a production path or perform a real backup/restore.

## Safety notes / limitations

- This is not a complete backup system and does not satisfy Phase 10 exit criteria.
- The VPS has one physical disk; local backup files are not an independent disaster-recovery copy.
- The configured GPG public key must have a matching private key held securely outside the VPS. Losing it makes encrypted backups unrecoverable.
- GPG key import, secret-file provisioning, actual backup execution, cloud upload, scheduling and restore require separate approval and validation.
- Database inventory is collected using the least-privilege backup account. `local` is excluded from the inventory; `mongodump` handles its own oplog semantics.
