#!/usr/bin/env bash
# Phase 10.2: the single operational entry point for the backup system.
#   backupctl.sh [--env production|staging] [--config-dir DIR] <command> [options]
# Commands: preflight backup upload retry verify images config retention restore status run watch stats setup schema
# 'run' = the whole daily job (preflight -> dump -> verify -> upload both destinations -> retry sweep -> images -> alerts).
# All behaviour comes from the central configuration contract (docs/PHASE10-BACKUP-ENV-REFERENCE.md); there are no
# per-script settings. This file only checks that the code it is about to run cannot be modified by another user.
set -Eeuo pipefail
umask 077
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
command -v python3 >/dev/null 2>&1 || { echo "ERROR: python3 not found" >&2; exit 1; }
trusted() { # regular file or directory, owned by root or this user, not writable by group/other
  local p="$1" mode owner
  [[ -e "$p" && ! -L "$p" ]] || { echo "ERROR: missing or symlinked component: $p" >&2; return 1; }
  mode="$(stat -c '%a' "$p")"; owner="$(stat -c '%u' "$p")"
  { (( (8#$mode & 022) == 0 )) && [[ "$owner" == "$(id -u)" || "$owner" == 0 ]]; } \
    || { echo "ERROR: component is writable by others or has an untrusted owner: $p" >&2; return 1; }
}
for f in "$SCRIPT_DIR/backup-mongo.sh" "$SCRIPT_DIR/verify-local-backup.sh" "$SCRIPT_DIR/lib" "$SCRIPT_DIR/bkmain.py" \
         "$SCRIPT_DIR/bk" "$SCRIPT_DIR/config-schema.tsv" "$SCRIPT_DIR/lib/process-safety.sh" "$SCRIPT_DIR/lib/scan-workdir.py" "$SCRIPT_DIR/shim" "$SCRIPT_DIR/shim/docker"; do
  trusted "$f" || exit 1
done
for f in "$SCRIPT_DIR"/bk/*.py; do trusted "$f" || exit 1; done
export PYTHONDONTWRITEBYTECODE=1
exec python3 "$SCRIPT_DIR/bkmain.py" "$@"
