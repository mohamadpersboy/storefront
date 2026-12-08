#!/usr/bin/env bash
# One command to deploy the latest commit of the checked-out branch.
#   sudo bash /opt/storefront/repo/scripts/vps/update.sh
# It pulls the repo (fast-forward only), then deploys the image built for HEAD.
{
  set -euo pipefail
  [ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
  REPO=/opt/storefront/repo
  git -C "$REPO" pull --ff-only
  SHA="$(git -C "$REPO" rev-parse HEAD)"
  "$REPO/scripts/deploy.sh" "$SHA"
  # Warm the pages after a healthy deploy. A failed warm-up is a warning, not a rollback.
  "$REPO/scripts/vps/warmup.sh" || echo "WARNING: warm-up failed; check: docker logs storefront-app" >&2
}
