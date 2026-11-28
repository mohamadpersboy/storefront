#!/usr/bin/env bash
# Root-only. Reads a gzip'd `docker save` stream from stdin, loads it,
# then runs deploy.sh from the repo checkout. Usage: receive-image.sh <sha>
set -euo pipefail
SHA="${1:?sha required}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "bad sha" >&2; exit 2; }

MAX=$((1500 * 1024 * 1024))
TMP="$(mktemp /opt/storefront/incoming/img.XXXXXX)"
trap 'rm -f "$TMP"' EXIT

head -c "$((MAX + 1))" > "$TMP"
[ "$(stat -c %s "$TMP")" -le "$MAX" ] || { echo "payload too large" >&2; exit 4; }
gzip -t "$TMP"
gunzip -c "$TMP" | docker load
docker image inspect "storefront:$SHA" >/dev/null || { echo "tag storefront:$SHA missing after load" >&2; exit 5; }

exec /opt/storefront/repo/scripts/deploy.sh "$SHA"
