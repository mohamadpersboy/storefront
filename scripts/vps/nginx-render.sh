#!/usr/bin/env bash
# Render the nginx site config for one mode into a directory (default.conf + hsts.inc).
#   nginx-render.sh <bootstrap|production> <out-dir>
# Env (all validated): DOMAIN (saghatchi.ir) EXTRA_NAMES ("www.saghatchi.ir") UPSTREAM (app:3000)
#   RESOLVER (127.0.0.11) HSTS_MAX_AGE (0 = no HSTS header)
# It only writes the two files in <out-dir>. It never starts or reloads anything.
set -euo pipefail
MODE="${1:?usage: nginx-render.sh <bootstrap|production> <out-dir>}"
OUT="${2:?usage: nginx-render.sh <bootstrap|production> <out-dir>}"
case "$MODE" in bootstrap | production) ;; *) echo "mode must be bootstrap or production" >&2; exit 2 ;; esac
DOMAIN="${DOMAIN:-saghatchi.ir}"
EXTRA_NAMES="${EXTRA_NAMES-www.saghatchi.ir}"
UPSTREAM="${UPSTREAM:-app:3000}"
RESOLVER="${RESOLVER:-127.0.0.11}"
HSTS_MAX_AGE="${HSTS_MAX_AGE:-0}"
host_re='^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$'
[[ "$DOMAIN" =~ $host_re ]] || { echo "bad DOMAIN" >&2; exit 2; }
NAMES="$DOMAIN"
for n in $EXTRA_NAMES; do [[ "$n" =~ $host_re ]] || { echo "bad EXTRA_NAMES entry" >&2; exit 2; }; NAMES="$NAMES $n"; done
[[ "$UPSTREAM" =~ ^[A-Za-z0-9.-]+:[0-9]{1,5}$ ]] || { echo "bad UPSTREAM" >&2; exit 2; }
[[ "$RESOLVER" =~ ^[0-9.]+$ ]] || { echo "bad RESOLVER" >&2; exit 2; }
[[ "$HSTS_MAX_AGE" =~ ^[0-9]{1,9}$ ]] || { echo "bad HSTS_MAX_AGE" >&2; exit 2; }
TPL="$(cd "$(dirname "$0")/../.." && pwd)/deploy/nginx/templates/$MODE.conf.tpl"
[ -f "$TPL" ] || { echo "missing template $TPL" >&2; exit 1; }
mkdir -p "$OUT"
tmp="$(mktemp "$OUT/.default.XXXXXX")"
sed -e "s|@DOMAIN@|$DOMAIN|g" -e "s|@SERVER_NAMES@|$NAMES|g" -e "s|@UPSTREAM@|$UPSTREAM|g" -e "s|@RESOLVER@|$RESOLVER|g" "$TPL" > "$tmp"
chmod 0644 "$tmp"; mv "$tmp" "$OUT/default.conf"
if [ "$HSTS_MAX_AGE" -gt 0 ] && [ "$MODE" = production ]; then
  printf 'add_header Strict-Transport-Security "max-age=%s" always;\n' "$HSTS_MAX_AGE" > "$OUT/hsts.inc"
else
  printf '# HSTS disabled\n' > "$OUT/hsts.inc"
fi
chmod 0644 "$OUT/hsts.inc"
# Optional media hosts. TLS blocks are included only when the caller says the certificate exists.
render_media() { # file, domain, root, tls
  rm -f "$OUT/$1"
  [ -n "$2" ] || return 0
  [[ "$2" =~ $host_re ]] || { echo "bad media domain" >&2; exit 2; }
  local drop=''; [ "$4" = 1 ] || drop='/^#TLS-BEGIN/,/^#TLS-END/d'
  sed -e "$drop" -e "s|@MEDIA_DOMAIN@|$2|g" -e "s|@MEDIA_ROOT@|$3|g" "$(dirname "$TPL")/media.conf.tpl" > "$OUT/$1"
  chmod 0644 "$OUT/$1"
}
render_media media.conf "${MEDIA_DOMAIN:-}" /srv/media "${MEDIA_TLS:-0}"
render_media media-staging.conf "${MEDIA_STAGING_DOMAIN:-}" /srv/media-staging "${MEDIA_STAGING_TLS:-0}"
echo "rendered $MODE config for: $NAMES (hsts_max_age=$HSTS_MAX_AGE) -> $OUT"
