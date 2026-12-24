#!/usr/bin/env bash
# Runtime test of the media virtual host with a host nginx and a self-signed certificate.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
T="$(mktemp -d)"; chmod 755 "$T"
trap 'nginx -c "$T/nginx.conf" -s stop 2>/dev/null || true; rm -rf "$T"' EXIT
D=media.example.invalid
KEY=products/00000000-0000-4000-8000-000000000001.webp
mkdir -p "$T/media/products" "$T/conf.d" "$T/snippets" "$T/le/live/$D"
printf 'img' > "$T/media/$KEY"; printf 'secret' > "$T/secret"
ln -s "$T/secret" "$T/media/products/0000.webp"
chmod -R a+rX "$T"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$D" \
  -keyout "$T/le/live/$D/privkey.pem" -out "$T/le/live/$D/fullchain.pem" 2>/dev/null
MEDIA_DOMAIN=$D MEDIA_TLS=1 "$ROOT/scripts/vps/nginx-render.sh" production "$T/conf.d" >/dev/null
cp "$ROOT"/deploy/nginx/snippets/*.conf "$T/snippets/"
sed -i "s|/etc/nginx/conf.d|$T/conf.d|g; s|/etc/nginx/snippets|$T/snippets|g; s|/etc/letsencrypt|$T/le|g; s|/srv/media|$T/media|g; s|listen 8080|listen 18080|; s|listen 8443|listen 18443|" \
  "$T/conf.d/media.conf" "$T/snippets/security-headers.conf"
. "$ROOT/scripts/ci/nginx-http2-compat.sh"; nginx_http2_compat nginx "$T/conf.d/media.conf"
printf 'pid %s/pid;\nerror_log %s/error.log;\nevents {}\nhttp { access_log off; types { image/webp webp; } include %s/conf.d/media.conf; }\n' "$T" "$T" "$T" > "$T/nginx.conf"
nginx -c "$T/nginx.conf"
code() { curl -sk --resolve "$D:18443:127.0.0.1" -o /dev/null -w '%{http_code}' "$@"; }
check() { [ "$2" = "$3" ] && echo "PASS $1" || { echo "FAIL $1: got $2, want $3"; exit 1; }; }
U="https://$D:18443"
check "image is served" "$(code "$U/$KEY")" 200
c="$(code "$U/products/0000.webp")"; [[ "$c" = 403 || "$c" = 404 ]] && echo "PASS symlink is refused ($c)" || { echo "FAIL symlink: $c"; exit 1; }
check "other paths are 404" "$(code "$U/secret")" 404
check "PUT is refused" "$(code -X PUT "$U/$KEY")" 403
curl -skI --resolve "$D:18443:127.0.0.1" "$U/$KEY" | grep -qi 'immutable' && echo "PASS immutable cache header"
check "status is 404 while a check fails" "$(code "$U/status")" 404
mkdir "$T/conf.d/status"; echo OK > "$T/conf.d/status/ok"; chmod -R a+rX "$T/conf.d"
check "status is 200 when all is good" "$(code "$U/status")" 200
rm "$T/conf.d/media.conf"
"$ROOT/scripts/vps/nginx-render.sh" production "$T/conf.d" >/dev/null
[ ! -e "$T/conf.d/media.conf" ] && echo "PASS no media config without MEDIA_DOMAIN"
