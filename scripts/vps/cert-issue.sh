#!/usr/bin/env bash
# shellcheck disable=SC1090
# Request the first certificate with the certbot container (webroot method, no Docker socket in it).
#   sudo bash scripts/vps/cert-issue.sh --staging   test against Let's Encrypt STAGING (not trusted, no rate-limit risk)
#   sudo bash scripts/vps/cert-issue.sh --dry-run   test the whole path, save nothing
#   sudo bash scripts/vps/cert-issue.sh             real certificate
# Needs: nginx running in bootstrap mode, DNS of every name pointing to this VPS, port 80 reachable, CERTBOT_EMAIL set.
set -euo pipefail
BASE="${STOREFRONT_DIR:-/opt/storefront}"; REPO="$(cd "$(dirname "$0")/../.." && pwd)"; ENVF="${EDGE_ENV_FILE:-$BASE/edge.env}"
[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 1; }
[ -f "$ENVF" ] || { echo "missing $ENVF" >&2; exit 1; }
# shellcheck source=scripts/vps/edge-lib.sh
. "$REPO/scripts/vps/edge-lib.sh"
edge_load_env "$ENVF" || exit 1
edge_load_image_tag "$BASE" || exit 1
: "${DOMAIN:?DOMAIN missing in edge.env}"
[[ "${CERTBOT_EMAIL:-}" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || { echo "set CERTBOT_EMAIL in $ENVF" >&2; exit 1; }
args=(certonly --webroot -w /var/www/certbot --cert-name "$DOMAIN" --non-interactive --agree-tos -m "$CERTBOT_EMAIL" -d "$DOMAIN")
for n in ${EXTRA_NAMES-}; do args+=(-d "$n"); done
STAGING=0
for a in "$@"; do case "$a" in --staging) STAGING=1; args+=(--staging) ;; --dry-run) STAGING=1; args+=(--dry-run) ;; *) echo "unknown option $a" >&2; exit 2 ;; esac; done
[ "$STAGING" = 1 ] && echo "STAGING mode: the certificate will not be trusted by browsers" || echo "REAL certificate request"
docker compose -p storefront -f "$REPO/docker-compose.prod.yml" --env-file "$ENVF" --profile edge run --rm certbot "${args[@]}"
