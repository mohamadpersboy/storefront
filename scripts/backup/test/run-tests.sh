#!/usr/bin/env bash
# Phase 10.2 backupctl tests (synthetic: fake docker/curl, ephemeral GPG keys, REAL rclone against local-disk remotes).
# No real MongoDB, no VPS, no real credentials, no network. Runs unprivileged; started as root it re-runs as 'nobody'.
set -Eeuo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
if (( EUID == 0 )); then
  command -v setpriv >/dev/null || { echo "FAIL: setpriv required" >&2; exit 1; }
  RUNROOT="$(mktemp -d)"; mkdir -p "$RUNROOT/scripts" "$RUNROOT/home"
  cp -r "$ROOT/scripts/backup" "$RUNROOT/scripts/"; mkdir -p "$RUNROOT/docs" "$RUNROOT/deploy"; cp "$ROOT"/docs/PHASE10-*.md "$RUNROOT/docs/" 2>/dev/null || true; cp -r "$ROOT/deploy/systemd" "$RUNROOT/deploy/"
  chown -R 65534:65534 "$RUNROOT"; chmod 755 "$RUNROOT"
  rc=0; setpriv --reuid=65534 --regid=65534 --clear-groups env HOME="$RUNROOT/home" PATH="$PATH" bash "$RUNROOT/scripts/backup/test/run-tests.sh" "$@" || rc=$?
  rm -rf "$RUNROOT"; exit "$rc"
fi
cd "$(dirname "$0")"
command -v rclone >/dev/null || echo "WARNING: rclone not installed; remote tests will be SKIPPED (NOT VERIFIED)"
trap 'pkill -u "$(id -u)" gpg-agent 2>/dev/null || true' EXIT
python3 -W ignore -m unittest discover -s . -p "test_*.py" -v "$@"
