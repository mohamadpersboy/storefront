#!/usr/bin/env bash
# Phase 6 — prepares host-side files for the MongoDB container. Idempotent: never overwrites existing secrets.
#   sudo bash scripts/vps/mongo-setup.sh [--version 8.0.4] [--registry docker.arvancloud.ir/library/] [--dir /opt/storefront] [--resize]
# Creates (root only):
#   $DIR/secrets/                 0700
#   $DIR/secrets/mongo-keyfile    owner 999:999, mode 0400 (the mongod uid inside the image)
#   $DIR/secrets/mongo.secrets.env  0600  root/app/backup passwords (random, 32 chars)  — never printed
#   $DIR/mongo.compose.env        0644  NON-secret: image, WT cache GB, memory limit, oplog size, keyfile path
# Docker Hub is blocked from Iranian VPSs: pass the mirror prefix with --registry (image is then <registry>mongo:<version>).
# After the first pull, pin the digest:  sudo bash scripts/vps/mongo-setup.sh --pin-digest
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="${STOREFRONT_DIR:-/opt/storefront}"; VERSION="8.0.4"; REGISTRY=""; RESIZE=0; PIN=0; EXPLICIT_IMAGE=0
while [ $# -gt 0 ]; do case "$1" in
  --version) VERSION="$2"; EXPLICIT_IMAGE=1; shift;; --registry) REGISTRY="$2"; EXPLICIT_IMAGE=1; shift;; --dir) DIR="$2"; shift;;
  --resize) RESIZE=1;; --pin-digest) PIN=1;; *) echo "unknown option $1" >&2; exit 1;; esac; shift; done
SEC="$DIR/secrets"; ENVF="$DIR/mongo.compose.env"
install -d -m 0755 "$DIR"; install -d -m 0700 "$SEC"

if [ "$PIN" = 1 ]; then
  [ -f "$ENVF" ] || { echo "run setup first" >&2; exit 1; }
  img="$(sed -n 's/^MONGO_IMAGE=//p' "$ENVF")"; base="${img%%@*}"; base="${base%:*}"
  dig="$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$img" | sed -n '1p')"
  [ -n "$dig" ] || { echo "image $img not pulled yet: docker pull $img" >&2; exit 1; }
  sed -i "s|^MONGO_IMAGE=.*|MONGO_IMAGE=$dig|" "$ENVF"; echo "pinned: $dig"; exit 0
fi

if [ ! -f "$SEC/mongo-keyfile" ]; then
  umask 077; openssl rand -base64 756 > "$SEC/mongo-keyfile"
  echo "keyfile created"
else echo "keyfile exists (kept)"; fi
chown 999:999 "$SEC/mongo-keyfile"; chmod 0400 "$SEC/mongo-keyfile"

rnd() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32; }
if [ ! -f "$SEC/mongo.secrets.env" ]; then
  ( umask 077; {
    echo "# generated $(date -u +%FT%TZ) — do not commit, do not paste anywhere"
    echo "MONGO_ROOT_USER=mongo_root"; echo "MONGO_ROOT_PASSWORD=$(rnd)"
    echo "MONGO_APP_DB=${MONGO_APP_DB:-carpet}"; echo "MONGO_APP_USER=storefront_app"; echo "MONGO_APP_PASSWORD=$(rnd)"
    echo "MONGO_BACKUP_USER=storefront_backup"; echo "MONGO_BACKUP_PASSWORD=$(rnd)"
  } > "$SEC/mongo.secrets.env" )
  echo "secrets file created"
else echo "secrets file exists (kept)"; fi
chown root:root "$SEC/mongo.secrets.env"; chmod 0600 "$SEC/mongo.secrets.env"

if [ ! -f "$ENVF" ] || [ "$RESIZE" = 1 ]; then
  IMAGE="${REGISTRY}mongo:${VERSION}"
  # --resize must NOT undo the mirror prefix or the digest pin: keep the existing image unless --version/--registry was given.
  if [ -f "$ENVF" ] && [ "$EXPLICIT_IMAGE" = 0 ]; then prev="$(sed -n 's/^MONGO_IMAGE=//p' "$ENVF")"; [ -n "$prev" ] && IMAGE="$prev"; fi
  SIZING="$(bash "$HERE/mongo-sizing.sh")"          # report goes to stderr, KEY=VALUE to stdout
  cache="$(sed -n 's/^MONGO_WT_CACHE_GB=//p' <<<"$SIZING")"; limit="$(sed -n 's/^MONGO_MEM_LIMIT=//p' <<<"$SIZING")"
  {
    echo "# NON-secret compose values (generated $(date -u +%FT%TZ)). Re-run with --resize after RAM or neighbours change."
    echo "MONGO_IMAGE=${IMAGE}"
    echo "MONGO_WT_CACHE_GB=$cache"; echo "MONGO_MEM_LIMIT=$limit"; echo "MONGO_OPLOG_MB=1024"
    echo "MONGO_KEYFILE=$SEC/mongo-keyfile"
  } > "$ENVF"; chmod 0644 "$ENVF"; echo "compose env written: $ENVF"
else echo "compose env exists (kept; use --resize to recompute sizing)"; fi

echo; echo "== result (no secret values shown) =="
stat -c '%A %U:%G %n' "$SEC" "$SEC/mongo-keyfile" "$SEC/mongo.secrets.env" "$ENVF"
sed -n 's/^\(MONGO_IMAGE\|MONGO_WT_CACHE_GB\|MONGO_MEM_LIMIT\|MONGO_OPLOG_MB\)=/  \1=/p' "$ENVF"
echo; echo "next: docker pull \$(sed -n 's/^MONGO_IMAGE=//p' $ENVF) && sudo bash $0 --pin-digest   # optional digest pin"
echo "      docker compose -f docker-compose.mongo.yml --env-file $ENVF up -d && sudo bash scripts/vps/mongo-bootstrap.sh"
