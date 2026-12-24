#!/usr/bin/env bash
# Phase 14: move the site to its final domain (saghatchi.ir). DNS itself is changed by the owner in the registrar panel.
#   cutover.sh check      read-only: what DNS says now
#   cutover.sh prepare    BEFORE the DNS change: nginx also answers certificate checks for the final names. No visible change.
#   cutover.sh switch     AFTER the DNS change: certificate, nginx, site address. Undoes itself if a step fails.
#   cutover.sh rollback   back to the settings saved by prepare
# Never prints .env contents. Needs root.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
BASE="${STOREFRONT_DIR:-/opt/storefront}"; REPO="$(cd "$(dirname "$0")/../.." && pwd)"
NEW="${NEW_DOMAIN:-saghatchi.ir}"; WWW="www.$NEW"; IP="${EDGE_PUBLIC_IP:-185.165.28.58}"
APP="${APP_CONTAINER:-storefront-app}"; ENVF="$BASE/edge.env"; APPENV="$BASE/.env.production"; SAVE="$BASE/state/cutover"
# shellcheck source=scripts/vps/edge-lib.sh
. "$REPO/scripts/vps/edge-lib.sh"
die() { echo "ERROR: $*" >&2; exit 1; }
[ -f "$ENVF" ] && [ -f "$APPENV" ] || die "missing $ENVF or $APPENV"

set_kv() { # file key value: replace one line, keep owner and mode
  local tmp; tmp="$(mktemp "$1.tmp.XXXXXX")"
  sed "/^$2=/d" "$1" > "$tmp"; [ -z "$(tail -c1 "$tmp")" ] || echo >> "$tmp"
  printf '%s=%s\n' "$2" "$3" >> "$tmp"
  chown --reference="$1" "$tmp"; chmod --reference="$1" "$tmp"; mv "$tmp" "$1"
}

dns_check() { # ask four public resolvers directly; every answer must be exactly our IP, with no IPv6 record
  docker exec -i "$APP" node - "$IP" "$NEW" "$WWW" <<'JS'
const dns = require("node:dns").promises;
const [ip, ...names] = process.argv.slice(2);
(async () => {
  let bad = 0;
  for (const server of ["1.1.1.1", "8.8.8.8", "178.22.122.100", "185.51.200.2"]) {
    const r = new dns.Resolver({ timeout: 4000, tries: 2 }); r.setServers([server]);
    for (const n of names) {
      const a = await r.resolve4(n).catch((e) => [e.code]);
      const six = await r.resolve6(n).catch(() => []);
      const ok = a.length === 1 && a[0] === ip && six.length === 0;
      if (!ok) bad++;
      console.log(`${ok ? "PASS" : "WAIT"}  ${server}  ${n} -> ${a.join(",")}${six.length ? "  IPv6: " + six.join(",") : ""}`);
    }
  }
  process.exit(bad ? 1 : 0);
})();
JS
}

probe_ok() { # `nginx -s reload` returns before the new workers take over, so the first answer can still be the old config
  for _ in $(seq 15); do
    [ "$(curl -sS --noproxy '*' --max-time 10 --resolve "$1:80:127.0.0.1" "http://$1/.well-known/acme-challenge/cutover-probe" 2>/dev/null)" = ok ] && return 0
    sleep 1
  done
  return 1
}

recreate_app() {
  edge_load_image_tag "$BASE"
  docker compose -p storefront -f "$REPO/docker-compose.prod.yml" up -d --force-recreate app </dev/null
  for _ in $(seq "${HEALTH_TRIES:-60}"); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$APP" 2>/dev/null)" = healthy ] && return 0
    sleep 2
  done
  echo "app is not healthy" >&2; return 1
}

site_ok() { # home page, health and www redirect through the local nginx, with real certificate validation
  local R=(--resolve "$NEW:443:127.0.0.1" --resolve "$WWW:443:127.0.0.1")
  for u in /api/ready / /login; do
    curl -fsS --noproxy '*' --max-time 30 -o /dev/null "${R[@]}" "https://$NEW$u" || { echo "failed: https://$NEW$u" >&2; return 1; }
  done
  [ "$(curl -sS --noproxy '*' --max-time 15 -o /dev/null -w '%{redirect_url}' "${R[@]}" "https://$WWW/faq")" = "https://$NEW/faq" ] || { echo "failed: www redirect" >&2; return 1; }
}

restore() {
  [ -s "$SAVE/edge.env" ] && [ -s "$SAVE/app-url" ] || die "nothing saved: run prepare first"
  cat "$SAVE/edge.env" > "$ENVF"
  set_kv "$APPENV" NEXT_PUBLIC_APP_URL "$(cat "$SAVE/app-url")"
  bash "$REPO/scripts/vps/edge.sh" mode production
  recreate_app
  bash "$REPO/scripts/vps/warmup.sh" || true
  echo "restored: site address is $(cat "$SAVE/app-url")"
}

case "${1:-}" in
check) dns_check || true ;;
prepare)
  old="$(edge_kv "$ENVF" DOMAIN)"; url="$(edge_kv "$APPENV" NEXT_PUBLIC_APP_URL)"
  [ -n "$old" ] && [ -n "$url" ] || die "DOMAIN or NEXT_PUBLIC_APP_URL is empty"
  [ "$old" != "$NEW" ] || die "already switched to $NEW"
  if [ ! -s "$SAVE/edge.env" ]; then
    install -d -m 0700 "$SAVE"; (umask 077; cat "$ENVF" > "$SAVE/edge.env"; printf '%s' "$url" > "$SAVE/app-url")
  fi
  set_kv "$ENVF" EXTRA_NAMES "$NEW $WWW"
  bash "$REPO/scripts/vps/edge.sh" mode production || { cat "$SAVE/edge.env" > "$ENVF"; die "nginx refused the config; settings restored"; }
  probe="$BASE/acme-webroot/.well-known/acme-challenge"; mkdir -p "$probe"; echo ok > "$probe/cutover-probe"
  chown -R 101:101 "$BASE/acme-webroot"; chmod -R a+rX "$BASE/acme-webroot"   # certbot (uid 101) must be able to write here
  for n in "$NEW" "$WWW"; do
    probe_ok "$n" && echo "PASS  certificate check path answers for $n" || { rm -f "$probe/cutover-probe"; die "certificate check path does not answer for $n"; }
  done
  rm -f "$probe/cutover-probe"
  echo "prepare: OK (saved: $old, $url). Next: change DNS, then run: cutover.sh check" ;;
switch)
  [ -s "$SAVE/edge.env" ] || die "run prepare first"
  [ "$(edge_kv "$ENVF" DOMAIN)" != "$NEW" ] || die "already switched to $NEW"
  dns_check || die "DNS is not ready everywhere; nothing was changed. Wait and run again."
  old="$(edge_kv "$SAVE/edge.env" DOMAIN)"
  plan="$(mktemp "$BASE/state/cutover/plan.XXXXXX")"; trap 'rm -f "$plan"' EXIT
  cat "$ENVF" > "$plan"; set_kv "$plan" DOMAIN "$NEW"; set_kv "$plan" EXTRA_NAMES "$WWW $old"
  # Short HSTS for the first days, so a DNS rollback is not blocked by browsers.
  set_kv "$plan" HSTS_MAX_AGE 300
  echo "== certificate (test)"; EDGE_ENV_FILE="$plan" bash "$REPO/scripts/vps/cert-issue.sh" --dry-run || die "certificate test failed; the site was not changed"
  echo "== certificate (real)"; EDGE_ENV_FILE="$plan" bash "$REPO/scripts/vps/cert-issue.sh" || die "certificate failed; the site was not changed"
  echo "== nginx and site address"
  cat "$plan" > "$ENVF"; set_kv "$APPENV" NEXT_PUBLIC_APP_URL "https://$NEW"
  if bash "$REPO/scripts/vps/edge.sh" mode production && recreate_app && site_ok; then
    bash "$REPO/scripts/vps/warmup.sh" || echo "WARNING: warm-up failed" >&2
    echo "switch: OK. The site address is https://$NEW"
  else
    echo "switch FAILED: restoring the previous address" >&2; restore; exit 1
  fi ;;
rollback) restore ;;
*) sed -n 2,7p "$0"; exit 2 ;;
esac
