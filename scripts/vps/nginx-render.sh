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
echo "rendered $MODE config for: $NAMES (hsts_max_age=$HSTS_MAX_AGE) -> $OUT"
