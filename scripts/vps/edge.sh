#!/usr/bin/env bash
# shellcheck disable=SC1090
# Phase 9 edge helper for the VPS (nginx container + certificate files). Run as root.
#   edge.sh preflight   read-only checks; changes nothing
#   edge.sh setup       create directories + edge.env template + BOOTSTRAP config. Does NOT start nginx.
#   edge.sh mode <bootstrap|production>   render config, test it INSIDE the nginx container, reload (rollback on failure)
#   edge.sh up          start the nginx container (this PUBLISHES host ports 80/443, see runbook)
#   edge.sh status      container state, config test, certificate end date
# Settings: /opt/storefront/edge.env (non-secret): DOMAIN EXTRA_NAMES CERTBOT_EMAIL HSTS_MAX_AGE NGINX_IMAGE CERTBOT_IMAGE
# edge.env is parsed, never executed (no `source`). The app image tag comes from $BASE/state/current.
set -euo pipefail
BASE="${STOREFRONT_DIR:-/opt/storefront}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
ENVF="$BASE/edge.env"
# shellcheck source=scripts/vps/edge-lib.sh
. "$REPO/scripts/vps/edge-lib.sh"
COMPOSE=(docker compose -p storefront -f "$REPO/docker-compose.prod.yml" --env-file "$ENVF" --profile edge)
die() { echo "ERROR: $*" >&2; exit 1; }
load_env() { edge_load_env "$ENVF" || exit 1; }
need_root() { [ "$(id -u)" = 0 ] || die "run as root (sudo)"; }

cmd_preflight() {
  # READ-ONLY: no file, service, port, firewall or Docker object is created or changed.
  # edge.env (if present) is parsed with grep, never executed.
  local DK=(docker) blockers=0 dom ip want tag
  if ! docker info >/dev/null 2>&1; then
    if sudo -n docker info >/dev/null 2>&1; then DK=(sudo -n docker); else DK=(); fi
  fi
  echo "== read-only preflight =="
  if [ "${#DK[@]}" = 0 ]; then echo "docker: not usable by this user (run with sudo)"; blockers=$((blockers + 1))
  else "${DK[@]}" --version; "${DK[@]}" compose version 2>/dev/null || { echo "compose: MISSING"; blockers=$((blockers + 1)); }; fi
  echo "-- listeners on 80/443 (must be empty before the first start)"
  ss -ltn 2>/dev/null | awk 'NR==1 || $4 ~ /:(80|443)$/' || true
  if ss -ltn 2>/dev/null | awk '$4 ~ /:(80|443)$/ {f=1} END {exit !f}'; then echo "BLOCKER: something already listens on 80/443"; blockers=$((blockers + 1)); fi
  echo "-- ufw"
  if [ "$(id -u)" = 0 ]; then ufw status 2>&1 | head -12 || true
  elif sudo -n true 2>/dev/null; then sudo -n ufw status 2>&1 | head -12 || true
  else echo "ufw: needs root; re-run with sudo to see it"; fi
  echo "-- containers"
  if [ "${#DK[@]}" -gt 0 ]; then "${DK[@]}" ps -a --format '{{.Names}}\t{{.Status}}' 2>/dev/null | grep -E 'storefront' || echo "(none)"; fi
  echo "-- network storefront_db"
  if [ "${#DK[@]}" -gt 0 ]; then "${DK[@]}" network inspect storefront_db --format '{{.Name}} internal={{.Internal}}' 2>/dev/null || echo "missing"; fi
  echo "-- app image tag file"
  if [ -f "$BASE/state/current" ]; then
    tag="$(head -n 1 "$BASE/state/current" | tr -d '[:space:]')"
    [[ "$tag" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] && echo "present: $BASE/state/current = ${tag:0:12}..." || { echo "INVALID: $BASE/state/current"; blockers=$((blockers + 1)); }
  else echo "MISSING: $BASE/state/current"; blockers=$((blockers + 1)); fi
  echo "-- files"
  for p in "$ENVF" "$BASE/nginx/conf.d/default.conf" "$BASE/letsencrypt" "$BASE/acme-webroot"; do [ -e "$p" ] && echo "present: $p" || echo "absent:  $p"; done
  dom="${DOMAIN:-}"
  [ -z "$dom" ] && [ -f "$ENVF" ] && dom="$(edge_kv "$ENVF" DOMAIN)"
  dom="${dom:-staging.saghatchi.ir}"
  want="${EDGE_PUBLIC_IP:-185.165.28.58}"
  [[ "$dom" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "bad DOMAIN '$dom'"; dom="staging.saghatchi.ir"; }
  echo "-- DNS (system resolver; expected IP $want)"
  ip="$(getent ahostsv4 "$dom" 2>/dev/null | awk 'NR==1 {print $1}')"
  if [ -z "$ip" ]; then echo "$dom: no DNS answer (create the A record before requesting a certificate)"
  elif [ "$ip" = "$want" ]; then echo "$dom -> $ip  MATCH"
  else echo "$dom -> $ip  MISMATCH (expected $want)"; fi
  for other in saghatchi.ir www.saghatchi.ir; do
    [ "$other" = "$dom" ] && continue
    o="$(getent ahostsv4 "$other" 2>/dev/null | awk "NR==1 {print \$1}")"; echo "$other -> ${o:-no answer}  (informational: must stay unchanged until phase 14)"
  done
  echo "preflight finished: blockers=$blockers (nothing was changed)"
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
# Non-secret edge settings (parsed, never executed). Phase 9 test name only;
# saghatchi.ir and www.saghatchi.ir stay untouched until phase 14.
# Alerts: journal only. SMS stays off until /opt/storefront/secrets/alert.env exists with ALERT_SMS_ENABLE=1.
DOMAIN=staging.saghatchi.ir
EXTRA_NAMES=
CERTBOT_EMAIL=Persboy.dev@gmail.com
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
  local media staging_media media_tls=0 staging_tls=0
  media="$(edge_kv "$ENVF" MEDIA_DOMAIN)"; staging_media="$(edge_kv "$ENVF" MEDIA_STAGING_DOMAIN)"
  if [ -n "$media" ] && [ -f "$BASE/letsencrypt/live/$media/fullchain.pem" ]; then media_tls=1; fi
  if [ -n "$staging_media" ] && [ -f "$BASE/letsencrypt/live/$staging_media/fullchain.pem" ]; then staging_tls=1; fi
  MEDIA_DOMAIN="$media" MEDIA_TLS="$media_tls" MEDIA_STAGING_DOMAIN="$staging_media" MEDIA_STAGING_TLS="$staging_tls" \
  DOMAIN="$DOMAIN" EXTRA_NAMES="${EXTRA_NAMES-}" HSTS_MAX_AGE="${HSTS_MAX_AGE:-0}" "$REPO/scripts/vps/nginx-render.sh" "$mode" "$dir"
  if docker ps --format '{{.Names}}' | grep -qx storefront-nginx; then
    if ! reload_checked; then
      echo "config test/reload FAILED: restoring the previous config" >&2
      rm -f "$dir"/media*.conf; cp -a "$bak/." "$dir/"; docker exec storefront-nginx nginx -t && docker exec storefront-nginx nginx -s reload || true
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
  need_root; load_env; edge_load_image_tag "$BASE" || exit 1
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
