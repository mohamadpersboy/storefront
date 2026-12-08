#!/usr/bin/env bash
# Warm the page cache after a deploy. Runs inside the app container (secret stays there).
# Exit 0 = warmed or intentionally skipped; exit 1 = warm-up failed.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
CONTAINER="${STOREFRONT_CONTAINER:-storefront-app}"
TRIES="${WARMUP_TRIES:-4}"
WAIT="${WARMUP_WAIT:-5}"

if ! docker exec "$CONTAINER" printenv WARMUP_SECRET >/dev/null 2>&1; then
  echo "warm-up: skipped (WARMUP_SECRET is not set in the container; run scripts/vps/ensure-secrets.sh)"
  exit 0
fi
for ((i = 1; i <= TRIES; i++)); do
  if docker exec -i "$CONTAINER" node - < "$HERE/warmup.mjs"; then
    echo "warm-up: OK"
    exit 0
  fi
  echo "warm-up: try $i/$TRIES failed" >&2
  [ "$i" -lt "$TRIES" ] && sleep "$WAIT"
done
echo "warm-up: FAILED" >&2
exit 1
