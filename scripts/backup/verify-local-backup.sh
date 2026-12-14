#!/usr/bin/env bash
# Phase 10.1: verify ONE local backup directory (offline; needs no key, no network, no MongoDB).
# Proves local consistency only. It does not prove restorability or remote delivery.
# Optional: EXPECTED_GPG_FINGERPRINT=<40 hex> to pin the recipient recorded in the manifest.
set -Eeuo pipefail
umask 077
DIR="${1:-}"
[[ -n "$DIR" && -d "$DIR" ]] || { echo "Usage: verify-local-backup.sh <backup-directory>" >&2; exit 2; }
for f in SHA256SUMS manifest.json status.json databases.json; do
  [[ -f "$DIR/$f" ]] || { echo "FAIL: required backup artifact missing: $f" >&2; exit 1; }
done
[[ -s "$DIR/mongo.archive.gz.gpg" ]] || { echo "FAIL: encrypted archive missing or empty" >&2; exit 1; }
(
  cd "$DIR"
  sha256sum -c SHA256SUMS >/dev/null || { echo "FAIL: SHA-256 verification failed" >&2; exit 1; }
)
EXPECTED_GPG_FINGERPRINT="${EXPECTED_GPG_FINGERPRINT:-}" python3 - "$DIR" <<'PY'
import hashlib, json, os, re, sys
p = sys.argv[1]
def load(n): return json.load(open(os.path.join(p, n)))
m, s, d = load('manifest.json'), load('status.json'), load('databases.json')
# Exactly these files; anything else (e.g. a stray plaintext dump) is a failure.
allowed = {'mongo.archive.gz.gpg', 'manifest.json', 'status.json', 'databases.json', 'SHA256SUMS'}
extra = set(os.listdir(p)) - allowed
assert not extra, 'unexpected files in backup directory: %s' % sorted(extra)
listed = {l.split()[1].lstrip('*') for l in open(os.path.join(p, 'SHA256SUMS')) if l.strip()}
assert listed == allowed - {'SHA256SUMS'}, 'SHA256SUMS must cover exactly the four artifacts'
assert m['schema_version'] == 2 and s['schema_version'] == 2
assert m['backup_id'] == s['backup_id'] and m['environment'] == s['environment']
assert m['database_inventory']['names'] == d and 'local' not in d and d
# Local-only state machine: local success is recorded, overall stays PENDING, remotes PENDING.
assert s['local']['status'] == 'SUCCESS' and s['result'] == 'LOCAL_COMPLETE' and m['local_result'] == 'LOCAL_COMPLETE'
assert s['status'] == 'PENDING', 'overall status must stay PENDING until both remote destinations are verified'
assert s['destinations'] == {'parspack_cloud_storage': 'PENDING', 'google_drive': 'PENDING'}
assert m['remote'] == {'parspack_cloud_storage': 'PENDING', 'google_drive': 'PENDING'}
enc = m['encryption']
assert enc['format'] == 'OpenPGP' and enc['status'] == 'ENCRYPTED' and enc['single_recipient_verified'] is True
assert re.fullmatch(r'[0-9A-F]{40}', enc['recipient_fingerprint'])
want = os.environ.get('EXPECTED_GPG_FINGERPRINT', '').upper()
assert not want or want == enc['recipient_fingerprint'], 'recipient fingerprint differs from the expected one'
art = [a for a in m['artifacts'] if a['file'] == 'mongo.archive.gz.gpg']
assert len(art) == 1
f = os.path.join(p, 'mongo.archive.gz.gpg'); h = hashlib.sha256()
with open(f, 'rb') as fh:
    for b in iter(lambda: fh.read(1 << 20), b''): h.update(b)
assert art[0]['sha256'] == h.hexdigest() and art[0]['size_bytes'] == os.path.getsize(f) > 0
assert m['script']['version'] and m['started_at_utc'] and m['completed_at_utc']
print('PASS: manifest, inventory, status, checksums and local encrypted archive are consistent (local only; not a restore test)')
PY
