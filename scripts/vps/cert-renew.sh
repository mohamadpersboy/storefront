#!/usr/bin/env bash
# Renew certificates (certbot container) and reload nginx only if a certificate really changed.
# Run by storefront-cert-renew.timer. Safe to run by hand. Fails loudly (OnFailure -> alert hook).
set -euo pipefail
BASE="${STOREFRONT_DIR:-/opt/storefront}"; REPO="$(cd "$(dirname "$0")/../.." && pwd)"; ENVF="$BASE/edge.env"
DOCKER="${DOCKER_BIN:-docker}"
# shellcheck source=scripts/vps/edge-lib.sh
. "$REPO/scripts/vps/edge-lib.sh"
[ -f "$ENVF" ] || { echo "missing $ENVF" >&2; exit 1; }
edge_load_image_tag "$BASE" || exit 1
rm -f "$BASE/letsencrypt/.renewed"
"$DOCKER" compose -p storefront -f "$REPO/docker-compose.prod.yml" --env-file "$ENVF" --profile edge run --rm certbot \
  renew --non-interactive --deploy-hook "touch /etc/letsencrypt/.renewed"
if [ -f "$BASE/letsencrypt/.renewed" ]; then
  rm -f "$BASE/letsencrypt/.renewed"
  "$DOCKER" exec storefront-nginx nginx -t
  "$DOCKER" exec storefront-nginx nginx -s reload
  echo "certificate renewed; nginx reloaded"
else
  echo "no certificate was due for renewal"
fi
