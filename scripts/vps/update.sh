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
  exec "$REPO/scripts/deploy.sh" "$SHA"
}
