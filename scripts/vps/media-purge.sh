#!/usr/bin/env bash
# Purge media trash older than 30 days, inside a throwaway container of the running app image.
#   media-purge.sh [--apply]     without --apply: dry run
set -euo pipefail
BASE="${STOREFRONT_DIR:-/opt/storefront}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
[ -d "$BASE/media/trash" ] || { echo "no trash directory yet: nothing to do"; exit 0; }
IMAGE="$(docker inspect -f '{{.Config.Image}}' storefront-app)"
exec docker run --rm --network none --user 1001:1001 --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true \
  -v "$REPO/scripts/ops/media-purge-trash.mjs:/purge.mjs:ro" -v "$BASE/media:/srv/media" \
  --entrypoint node "$IMAGE" /purge.mjs "$@"
