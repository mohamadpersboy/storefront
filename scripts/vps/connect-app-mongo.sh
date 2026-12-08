#!/usr/bin/env bash
# Safely point the production app at the VPS Mongo user without printing its password.
# Run as root before deploying the Compose network change.
set -euo pipefail

BASE="${STOREFRONT_DIR:-/opt/storefront}"
ENV_FILE="$BASE/.env.production"
MONGO_SECRETS="$BASE/secrets/mongo.secrets.env"

[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
[ -f "$ENV_FILE" ] && [ -f "$MONGO_SECRETS" ] || { echo "required env/secret file is missing" >&2; exit 1; }
[ "$(stat -c '%u:%a' "$MONGO_SECRETS")" = "0:600" ] || { echo "Mongo secrets file must be root-owned mode 600" >&2; exit 1; }
[ "$(stat -c '%u' "$ENV_FILE")" = 0 ] || { echo "production env file must be root-owned" >&2; exit 1; }

# This generated file contains only controlled KEY=VALUE lines.
# Read only the managed Mongo variables; do not export secrets to child processes.
. "$MONGO_SECRETS"
: "${MONGO_APP_USER:?missing MONGO_APP_USER}"
: "${MONGO_APP_PASSWORD:?missing MONGO_APP_PASSWORD}"
MONGO_APP_DB="${MONGO_APP_DB:-carpet}"
[[ "$MONGO_APP_USER" =~ ^[A-Za-z0-9_]+$ && "$MONGO_APP_PASSWORD" =~ ^[A-Za-z0-9]+$ && "$MONGO_APP_DB" =~ ^[A-Za-z0-9_-]+$ ]] || {
  echo "unexpected Mongo credential characters; refusing to write URI" >&2; exit 1;
}

URI="mongodb://${MONGO_APP_USER}:${MONGO_APP_PASSWORD}@mongo:27017/${MONGO_APP_DB}?replicaSet=rs0&authSource=admin"
TMP="$(mktemp "$ENV_FILE.tmp.XXXXXX")"
trap 'rm -f "$TMP"' EXIT
sed '/^MONGODB_URI=/d' "$ENV_FILE" > "$TMP"
printf 'MONGODB_URI=%s\n' "$URI" >> "$TMP"
chmod 600 "$TMP"
chown root:root "$TMP"
mv -f "$TMP" "$ENV_FILE"
trap - EXIT
unset URI MONGO_APP_PASSWORD
echo "MONGODB_URI now targets the private VPS Mongo service; value hidden."
echo "Next: deploy the reviewed image with scripts/deploy.sh."
