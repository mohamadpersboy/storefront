#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
DIR="${1:-}"
[[ -n "$DIR" && -d "$DIR" ]] || { echo "Usage: verify-local-backup.sh <backup-directory>" >&2; exit 2; }
[[ -f "$DIR/SHA256SUMS" && -f "$DIR/manifest.json" && -f "$DIR/status.json" && -f "$DIR/databases.json" && -s "$DIR/mongo.archive.gz.gpg" ]] || { echo "FAIL: required backup artifact missing" >&2; exit 1; }
(
 cd "$DIR"
 sha256sum -c SHA256SUMS
)
python3 - "$DIR" <<'PY'
import json,os,sys
p=sys.argv[1]
m=json.load(open(os.path.join(p,'manifest.json')))
s=json.load(open(os.path.join(p,'status.json')))
d=json.load(open(os.path.join(p,'databases.json')))
assert m['schema_version']==1
assert m['backup_id']==s['backup_id']
assert m['environment']==s['environment']
assert m['database_inventory']['names']==d
assert 'local' not in d
assert s['status']=='PENDING', 'local-only Phase 10.1 status must remain PENDING until remote destinations are verified'
assert s['destinations']['parspack_cloud_storage']=='PENDING'
assert s['destinations']['google_drive']=='PENDING'
assert any(a['file']=='mongo.archive.gz.gpg' for a in m['artifacts'])
print('PASS: manifest, inventory, status and local encrypted archive are consistent')
PY
