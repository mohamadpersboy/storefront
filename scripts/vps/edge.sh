#!/usr/bin/env bash
# shellcheck disable=SC1090
# Phase 9 edge helper for the VPS (nginx container + certificate files). Run as root.
#   edge.sh preflight   read-only checks; changes nothing
#   edge.sh setup       create directories + edge.env template + BOOTSTRAP config. Does NOT start nginx.
#   edge.sh mode <bootstrap|production>   render config, test it INSIDE the nginx container, reload (rollback on failure)
#   edge.sh up          start the nginx container (this PUBLISHES host ports 80/443, see runbook)
#   edge.sh status      container state, config test, certificate end date
# Settings: /opt/storefront/edge.env (non-secret): DOMAIN EXTRA_NAMES CERTBOT_EMAIL HSTS_MAX_AGE NGINX_IMAGE CERTBOT_IMAGE
set -euo pipefail
BASE="${STOREFRONT_DIR:-/opt/storefront}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
ENVF="$BASE/edge.env"
COMPOSE=(docker compose -p storefront -f "$REPO/docker-compose.prod.yml" --env-file "$ENVF" --profile edge)
die() { echo "ERROR: $*" >&2; exit 1; }
load_env() { [ -f "$ENVF" ] || die "missing $ENVF (run: edge.sh setup)"; set -a; . "$ENVF"; set +a; }
need_root() { [ "$(id -u)" = 0 ] || die "run as root (sudo)"; }

cmd_preflight() {
  echo "== read-only preflight =="
  command -v docker >/dev/null && echo "docker: $(docker --version)" || echo "docker: MISSING"
  docker compose version 2>/dev/null || echo "compose: MISSING"
  echo "-- listeners on 80/443 (must be empty before the first start)"
  ss -ltn 2>/dev/null | awk 'NR==1 || $4 ~ /:(80|443)$/' || true
  echo "-- ufw"; ufw status 2>/dev/null | head -12 || echo "ufw: not available"
  echo "-- containers"; docker ps -a --format '{{.Names}}\t{{.Status}}' 2>/dev/null | grep -E 'storefront' || echo "(none)"
  echo "-- network storefront_db"; docker network inspect storefront_db --format '{{.Name}} internal={{.Internal}}' 2>/dev/null || echo "missing"
  echo "-- files"; for p in "$ENVF" "$BASE/nginx/conf.d/default.conf" "$BASE/letsencrypt" "$BASE/acme-webroot"; do [ -e "$p" ] && echo "present: $p" || echo "absent:  $p"; done
  if [ -f "$ENVF" ]; then
    . "$ENVF"; echo "-- DNS of ${DOMAIN:-?} (must equal this server's public IP before issuing a certificate)"
    getent hosts "${DOMAIN:-localhost}" || echo "no DNS answer"
  fi
  echo "preflight finished (nothing was changed)"
}

cmd_setup() {
  need_root
  mkdir -p "$BASE/nginx/conf.d" "$BASE/acme-webroot" "$BASE/letsencrypt" "$BASE/letsencrypt-lib" "$BASE/letsencrypt-logs"
  # uid 101 = nginx-unprivileged AND certbot (so the private key is readable by nginx without root)
  chown -R 101:101 "$BASE/acme-webroot" "$BASE/letsencrypt" "$BASE/letsencrypt-lib" "$BASE/letsencrypt-logs"
  chmod 0700 "$BASE/letsencrypt" "$BASE/letsencrypt-lib" "$BASE/letsencrypt-logs"; chmod 0755 "$BASE/acme-webroot"
  if [ ! -f "$ENVF" ]; then
    umask 077
    cat > "$ENVF" <<'EOT'
# Non-secret edge settings. Fill CERTBOT_EMAIL before issuing a certificate.
DOMAIN=saghatchi.ir
EXTRA_NAMES=www.saghatchi.ir
CERTBOT_EMAIL=
HSTS_MAX_AGE=0
EDGE_MODE=bootstrap
# Optional image overrides (for a registry mirror or a digest pin), e.g.:
# NGINX_IMAGE=docker.arvancloud.ir/nginxinc/nginx-unprivileged:1.28-alpine
# CERTBOT_IMAGE=docker.arvancloud.ir/certbot/certbot:v3.3.0
EOT
    echo "created $ENVF (edit it)"
  fi
  load_env
  DOMAIN="$DOMAIN" EXTRA_NAMES="${EXTRA_NAMES-}" HSTS_MAX_AGE=0 "$REPO/scripts/vps/nginx-render.sh" bootstrap "$BASE/nginx/conf.d"
  echo "setup done. nginx is NOT started."
}

reload_checked() {
  docker exec storefront-nginx nginx -t && docker exec storefront-nginx nginx -s reload
}

cmd_mode() {
  need_root; load_env
  local mode="${1:?bootstrap|production}" dir="$BASE/nginx/conf.d" bak
  if [ "$mode" = production ]; then
    [ -f "$BASE/letsencrypt/live/$DOMAIN/fullchain.pem" ] || die "no certificate for $DOMAIN yet (run cert-issue.sh first)"
  fi
  bak="$(mktemp -d)"; cp -a "$dir/." "$bak/" 2>/dev/null || true
  DOMAIN="$DOMAIN" EXTRA_NAMES="${EXTRA_NAMES-}" HSTS_MAX_AGE="${HSTS_MAX_AGE:-0}" "$REPO/scripts/vps/nginx-render.sh" "$mode" "$dir"
  if docker ps --format '{{.Names}}' | grep -qx storefront-nginx; then
    if ! reload_checked; then
      echo "config test/reload FAILED: restoring the previous config" >&2
      cp -a "$bak/." "$dir/"; docker exec storefront-nginx nginx -t && docker exec storefront-nginx nginx -s reload || true
      rm -rf "$bak"; exit 1
    fi
  else
    echo "nginx container is not running; config rendered only"
  fi
  rm -rf "$bak"
  sed -i '/^EDGE_MODE=/d' "$ENVF"; echo "EDGE_MODE=$mode" >> "$ENVF"
  echo "mode: $mode"
}

cmd_up() {
  need_root; load_env
  [ -f "$BASE/nginx/conf.d/default.conf" ] || die "no config rendered (run: edge.sh setup)"
  "${COMPOSE[@]}" config -q
  "${COMPOSE[@]}" up -d nginx
}

cmd_status() {
  load_env
  docker inspect -f '{{.Name}} {{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' storefront-nginx 2>&1 || true
  docker exec storefront-nginx nginx -t 2>&1 || true
  local c="$BASE/letsencrypt/live/$DOMAIN/fullchain.pem"
  [ -f "$c" ] && openssl x509 -enddate -noout -in "$c" || echo "no certificate yet"
}

case "${1:-}" in
  preflight) cmd_preflight ;; setup) cmd_setup ;; mode) shift; cmd_mode "$@" ;; up) cmd_up ;; status) cmd_status ;;
  *) sed -n 2,9p "$0"; exit 2 ;;
esac
