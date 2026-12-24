#!/usr/bin/env bash
# Phase 9 — runtime tests of the REAL nginx configs (deploy/nginx) against a stub app, with a host nginx binary.
# Paths are rewritten into a temp dir and ports shifted (8080->18080, 8443->18443); directives are unchanged.
# Covers: syntax (both modes), bootstrap, ACME path, redirect, HTTPS, HTTP/2, headers, proxy, rate limits,
# upload limits, cache rules, blocked paths, 502 page, TLS versions, log hygiene.
# Needs: nginx, curl (with HTTP/2), openssl, python3.   Usage: bash scripts/ci/nginx-config-test.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
NGINX="${NGINX_BIN:-nginx}"
. scripts/ci/nginx-http2-compat.sh
T="$(mktemp -d)"; PASS=0; FAIL=0; ROWS=()
HP=18080; SP=18443; APP=3999; DOM=saghatchi.ir
cleanup() { [ -f "$T/tmp/nginx.pid" ] && kill "$(cat "$T/tmp/nginx.pid")" 2>/dev/null; [ -n "${APPPID:-}" ] && kill "$APPPID" 2>/dev/null; sleep 0.3; rm -rf "$T"; }
trap cleanup EXIT; [ -n "${KEEP:-}" ] && trap - EXIT; echo "T=$T" >&2
ok() { PASS=$((PASS+1)); ROWS+=("PASS  $1"); }
bad() { FAIL=$((FAIL+1)); ROWS+=("FAIL  $1  -> $2"); }
t() { local name="$1"; shift; local out; if out="$("$@" 2>&1)"; then ok "$name"; else bad "$name" "$(echo "$out" | tail -2 | tr '\n' ' ')"; fi; }
eq() { [ "$1" = "$2" ] || { echo "got '$1' want '$2'"; return 1; }; }

mkdir -p "$T"/{snippets,conf.d,le/live/$DOM,webroot/.well-known/acme-challenge,html,cache,tmp}
MIME=/etc/nginx/mime.types
fix() { sed -e "s|/tmp/|$T/tmp/|g" -e "s|/etc/nginx/mime.types|$MIME|g" -e "s|/etc/nginx/snippets|$T/snippets|g" -e "s|/etc/nginx/conf.d|$T/conf.d|g" \
  -e "s|/etc/letsencrypt|$T/le|g" -e "s|/var/www/certbot|$T/webroot|g" -e "s|/usr/share/nginx/html|$T/html|g" \
  -e "s|/var/cache/nginx|$T/cache|g" -e "s|8080|$HP|g" -e "s|8443|$SP|g" "$1"; }
fix deploy/nginx/nginx.conf > "$T/nginx.conf"
for f in deploy/nginx/snippets/*.conf; do fix "$f" > "$T/snippets/$(basename "$f")"; done
cp deploy/nginx/html/50x.html "$T/html/"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$DOM" -keyout "$T/le/live/$DOM/privkey.pem" -out "$T/le/live/$DOM/fullchain.pem" 2>/dev/null

render() { # mode hsts
  local raw; raw="$(mktemp -d)"
  DOMAIN=$DOM EXTRA_NAMES="www.$DOM" UPSTREAM=127.0.0.1:$APP RESOLVER=127.0.0.1 HSTS_MAX_AGE="$2" bash scripts/vps/nginx-render.sh "$1" "$raw" >/dev/null || return 1
  fix "$raw/default.conf" > "$T/conf.d/default.conf"; nginx_http2_compat "$NGINX" "$T/conf.d/default.conf"; cp "$raw/hsts.inc" "$T/conf.d/hsts.inc"; rm -rf "$raw"
}
start() { "$NGINX" -p "$T" -c "$T/nginx.conf" -g "daemon off; user root;" >"$T/access.log" 2>"$T/error.log" & for _ in $(seq 40); do sleep 0.15; [ -f "$T/tmp/nginx.pid" ] && curl -s -o /dev/null "http://127.0.0.1:$HP/healthz" && return 0; done; return 1; }
stop() { [ -f "$T/tmp/nginx.pid" ] && kill "$(cat "$T/tmp/nginx.pid")"; for _ in $(seq 50); do ss -ltn | grep -q ":$HP " || return 0; sleep 0.1; done; }

# ---- stub app
cat > "$T/app.py" <<'PY'
import json, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
n = {"c": 0}
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _r(self):
        n["c"] += 1
        ln = int(self.headers.get("Content-Length") or 0); got = 0
        while got < ln: got += len(self.rfile.read(min(65536, ln - got)))
        b = json.dumps({"count": n["c"], "xff": self.headers.get("X-Forwarded-For"), "proto": self.headers.get("X-Forwarded-Proto"), "host": self.headers.get("Host"), "body": got}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json")
        self.send_header("X-Content-Type-Options", "nosniff"); self.send_header("X-Frame-Options", "DENY"); self.send_header("X-Powered-By", "stub")
        self.send_header("Cache-Control", "public, max-age=31536000, immutable"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    do_GET = do_POST = do_PUT = _r
ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
PY
python3 "$T/app.py" $APP & APPPID=$!
sleep 0.5
C="curl -s --max-time 10"; HS="--resolve $DOM:$SP:127.0.0.1 --resolve www.$DOM:$SP:127.0.0.1"; H1="--resolve $DOM:$HP:127.0.0.1"

# ---- 1. syntax, both modes
render bootstrap 0 && t "01 nginx -t (bootstrap)" "$NGINX" -t -p "$T" -c "$T/nginx.conf" -g "user root;"
t "01b bootstrap config has no certificate reference" bash -c "! grep -q ssl_certificate $T/conf.d/default.conf"
# ---- 2. bootstrap runtime
start || bad "02 bootstrap start" "$(tail -3 "$T/error.log")"
echo tok123 > "$T/webroot/.well-known/acme-challenge/tok"
t "03 bootstrap /healthz 200" bash -c "eq() { [ \"\$1\" = \"\$2\" ]; }; eq \$($C -o /dev/null -w '%{http_code}' $H1 http://$DOM:$HP/healthz) 200"
t "04 ACME challenge path served (bootstrap)" bash -c "[ \"\$($C $H1 http://$DOM:$HP/.well-known/acme-challenge/tok)\" = tok123 ]"
t "05 bootstrap other paths 503 + Retry-After" bash -c "$C -D - -o /dev/null $H1 http://$DOM:$HP/x | tr -d '\r' | grep -qi '^retry-after' && [ \$($C -o /dev/null -w '%{http_code}' $H1 http://$DOM:$HP/x) = 503 ]"
stop

# ---- 3. production
render production 300 && t "06 nginx -t (production)" "$NGINX" -t -p "$T" -c "$T/nginx.conf" -g "user root;"
start || bad "07 production start" "$(tail -3 "$T/error.log")"
t "08 ACME path still served (production, HTTP)" bash -c "[ \"\$($C $H1 http://$DOM:$HP/.well-known/acme-challenge/tok)\" = tok123 ]"
t "09 HTTP -> HTTPS 301 keeps path+query" bash -c "$C -D - -o /dev/null $H1 'http://$DOM:$HP/a/b?x=1' | tr -d '\r' | grep -q '^Location: https://$DOM/a/b?x=1' && [ \$($C -o /dev/null -w '%{http_code}' $H1 'http://$DOM:$HP/a') = 301 ]"
t "10 unknown Host on HTTP is closed (444)" bash -c "! $C -o /dev/null http://127.0.0.1:$HP/ ; [ \$? -ne 0 ] || true; ! $C -o /dev/null -H 'Host: evil.example' http://127.0.0.1:$HP/ "
t "11 HTTP /healthz open for container healthcheck" bash -c "[ \$($C -o /dev/null -w '%{http_code}' http://127.0.0.1:$HP/healthz) = 200 ]"
t "12 HTTPS proxy reaches the app" bash -c "$C -k $HS https://$DOM:$SP/hello | grep -q '\"count\"'"
t "13 HTTP/2 negotiated" bash -c "[ \"\$($C -k --http2 $HS -o /dev/null -w '%{http_version}' https://$DOM:$SP/)\" = 2 ]"
t "14 www redirects to the main name and keeps path+query" bash -c "$C -k -D - -o /dev/null $HS 'https://www.$DOM:$SP/a/b?x=1' | tr -d '\r' | grep -qi '^location: https://$DOM/a/b?x=1$'"
t "15 unknown SNI refused" bash -c "! $C -k --resolve other.example:$SP:127.0.0.1 https://other.example:$SP/"
HDR="$($C -k -D - -o /dev/null $HS https://$DOM:$SP/ | tr -d '\r')"
for h in "X-Content-Type-Options: nosniff" "X-Frame-Options: SAMEORIGIN" "Referrer-Policy: strict-origin-when-cross-origin" "Permissions-Policy: camera=()" "Strict-Transport-Security: max-age=300"; do
  t "16 header present: ${h%%:*}" bash -c "echo '$HDR' | grep -qi '^$h'"
done
t "16b nosniff is sent exactly once (upstream copy hidden)" bash -c "[ \$(echo '$HDR' | grep -ci '^x-content-type-options') = 1 ] && ! echo '$HDR' | grep -qi 'x-powered-by' && ! echo '$HDR' | grep -qi 'DENY'"
t "16c security headers also on nginx-made responses (404)" bash -c "$C -k -D - -o /dev/null $HS https://$DOM:$SP/api/v1/cron/notifications | tr -d '\r' | grep -qi '^x-frame-options: SAMEORIGIN'"
t "17 client X-Forwarded-For is overwritten (no spoofing)" bash -c "[ \"\$($C -k $HS -H 'X-Forwarded-For: 6.6.6.6' https://$DOM:$SP/ | python3 -c 'import sys,json;print(json.load(sys.stdin)[\"xff\"])')\" = 127.0.0.1 ]"
t "18 X-Forwarded-Proto is https" bash -c "$C -k $HS https://$DOM:$SP/ | grep -q '\"proto\": \"https\"'"
t "19 /api/v1/cron/* blocked (404)" bash -c "[ \$($C -k $HS -o /dev/null -w '%{http_code}' -X POST https://$DOM:$SP/api/v1/cron/notifications) = 404 ]"
t "20 /api/internal/* blocked (404)" bash -c "[ \$($C -k $HS -o /dev/null -w '%{http_code}' -X POST https://$DOM:$SP/api/internal/warmup) = 404 ]"
t "21 dynamic responses are not cached by nginx" bash -c "a=\$($C -k $HS https://$DOM:$SP/api/v1/x | python3 -c 'import sys,json;print(json.load(sys.stdin)[\"count\"])'); b=\$($C -k $HS https://$DOM:$SP/api/v1/x | python3 -c 'import sys,json;print(json.load(sys.stdin)[\"count\"])'); [ \$a != \$b ]"
t "22 /_next/static/ is cached (MISS then HIT)" bash -c "$C -k -D - -o /dev/null $HS https://$DOM:$SP/_next/static/a.js | tr -d '\r' | grep -qi 'x-cache-status: MISS' && $C -k -D - -o /dev/null $HS https://$DOM:$SP/_next/static/a.js | tr -d '\r' | grep -qi 'x-cache-status: HIT'"
head -c 1048576 /dev/zero > "$T/1m.bin"; head -c 3145728 /dev/zero > "$T/3m.bin"; head -c 10551297 /dev/zero > "$T/over.bin"; head -c 10551296 /dev/zero > "$T/exact.bin"
up() { $C -k $HS -o /dev/null -w '%{http_code}' -X POST --data-binary "@$1" -H 'Content-Type: application/octet-stream' "https://$DOM:$SP$2"; }
t "23 upload 1 MiB accepted on /api/v1/uploads" bash -c "[ \$($(declare -f up) ; C='$C'; HS='$HS'; DOM=$DOM; SP=$SP; up $T/1m.bin /api/v1/uploads) = 200 ]"
t "24 upload at the app cap (10551296 B) accepted" bash -c "$(declare -f up); C='$C'; HS='$HS'; DOM=$DOM; SP=$SP; [ \$(up $T/exact.bin /api/v1/uploads) = 200 ]"
t "25 upload 1 byte over the cap -> 413" bash -c "$(declare -f up); C='$C'; HS='$HS'; DOM=$DOM; SP=$SP; [ \$(up $T/over.bin /api/v1/uploads) = 413 ]"
t "26 other routes limited to 2 MiB (3 MiB -> 413)" bash -c "$(declare -f up); C='$C'; HS='$HS'; DOM=$DOM; SP=$SP; [ \$(up $T/3m.bin /api/v1/other) = 413 ]"
# rate limit: first 21 pass (rate+burst), the rest get 429; other zones unaffected
codes="$(for i in $(seq 30); do $C -k $HS -o /dev/null -w '%{http_code}\n' -X POST https://$DOM:$SP/api/v1/auth/otp/request; done)"
t "27 OTP request rate limit: 21 pass then 429" bash -c "[ \$(echo '$codes' | grep -c 200) -ge 20 ] && [ \$(echo '$codes' | grep -c 200) -le 23 ] && [ \$(echo '$codes' | grep -c 429) -ge 6 ]"
t "28 account phone OTP route shares the OTP zone (already limited)" bash -c "[ \$($C -k $HS -o /dev/null -w '%{http_code}' -X POST https://$DOM:$SP/api/v1/account/phone/request-otp) = 429 ]"
t "29 normal pages are not blocked by the OTP limiter" bash -c "[ \$($C -k $HS -o /dev/null -w '%{http_code}' https://$DOM:$SP/) = 200 ]"
t "30 normal browsing burst (60 requests) is not limited" bash -c "! (for i in \$(seq 60); do $C -k $HS -o /dev/null -w '%{http_code}\n' https://$DOM:$SP/page; done) | grep -q 429"
t "31 TLS 1.2 works" bash -c "$C -k --tlsv1.2 --tls-max 1.2 $HS -o /dev/null https://$DOM:$SP/"
t "32 TLS 1.3 works" bash -c "$C -k --tlsv1.3 $HS -o /dev/null https://$DOM:$SP/"
t "33 TLS 1.1 refused" bash -c "! $C -k --tls-max 1.1 $HS -o /dev/null https://$DOM:$SP/"
$C -k $HS -o /dev/null "https://$DOM:$SP/leak?token=SECRETQUERY123" -H 'Cookie: session=SECRETCOOKIE456' -H 'Authorization: Bearer SECRETAUTH789'
sleep 0.3
t "34 logs contain no query string, cookie or Authorization value" bash -c "! grep -q -e SECRETQUERY123 -e SECRETCOOKIE456 -e SECRETAUTH789 $T/access.log $T/error.log && grep -q '/leak' $T/access.log"
# app down -> custom 502 page, then recovers without reloading nginx
kill $APPPID; wait $APPPID 2>/dev/null; sleep 0.3
t "35 app down -> 502 with the Persian error page" bash -c "[ \$($C -k $HS -o /dev/null -w '%{http_code}' https://$DOM:$SP/) = 502 ] && $C -k $HS https://$DOM:$SP/ | grep -q 'سرویس'"
python3 "$T/app.py" $APP & APPPID=$!; sleep 0.6
t "36 app back -> proxy works again without nginx reload" bash -c "[ \$($C -k $HS -o /dev/null -w '%{http_code}' https://$DOM:$SP/) = 200 ]"
# renderer validation
t "37 renderer rejects a bad DOMAIN" bash -c "! DOMAIN='a;b' bash scripts/vps/nginx-render.sh production $T/x"
t "38 renderer rejects bad UPSTREAM" bash -c "! UPSTREAM='x y:1' bash scripts/vps/nginx-render.sh production $T/x"
t "39 HSTS is absent when HSTS_MAX_AGE=0" bash -c "DOMAIN=$DOM HSTS_MAX_AGE=0 bash scripts/vps/nginx-render.sh production $T/h >/dev/null && ! grep -q Strict-Transport $T/h/hsts.inc"

echo; echo "================ nginx config test results ================"; printf '%s\n' "${ROWS[@]}"
echo "PASS=$PASS FAIL=$FAIL"; [ "$FAIL" = 0 ]
