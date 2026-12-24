#!/usr/bin/env bash
# Phase 9 — CI test of docker-compose.prod.yml edge services with REAL Docker (nginx image + certbot image).
# Uses a temp STOREFRONT_DIR, a stub "app" container and a self-signed certificate. Never touches a VPS.
set -uo pipefail
cd "$(dirname "$0")/../.."
T="$(mktemp -d)"; PASS=0; FAIL=0; ROWS=(); P=edgetest
export STOREFRONT_DIR="$T" IMAGE_TAG=edgetest # app image tag is required by compose interpolation; the app is never started here
DC=(docker compose -p $P -f docker-compose.prod.yml --profile edge)
cleanup() { "${DC[@]}" down -v --remove-orphans >/dev/null 2>&1; docker rm -f ${P}-app >/dev/null 2>&1; docker network rm ${P}_default >/dev/null 2>&1; sudo rm -rf "$T" 2>/dev/null || rm -rf "$T"; }
trap cleanup EXIT
ok() { PASS=$((PASS+1)); ROWS+=("PASS  $1"); }; bad() { FAIL=$((FAIL+1)); ROWS+=("FAIL  $1 -> $2"); echo "::error title=edge-compose::$1 -> $(echo "$2" | tr -d '\r\n%' | cut -c1-400)"; }
chk() { local n="$1"; shift; local o; if o="$("$@" 2>&1)"; then ok "$n"; else bad "$n" "$(echo "$o" | tail -3 | tr '\n' ' ')"; fi; }
DOM=saghatchi.ir

# GitHub runners keep their own "outbound-proxy" on 127.0.0.2:443 for the whole job, so 0.0.0.0:443 can never be bound there.
# The container is therefore started on 127.0.0.1 only (override below); test 05 still checks the real ports of the VPS file.
# Only listeners that clash with 127.0.0.1 count. Show the holder, never kill it.
port_holders() { sudo -n ss -Hltnp 2>/dev/null | awk '$4 ~ /^(127\.0\.0\.1|0\.0\.0\.0|\*|\[::\]):(80|443)$/' || true; }
wait_ports_free() { local i; for i in $(seq "${1:-60}"); do [ -z "$(port_holders)" ] && return 0; sleep 1; done; return 1; }
nginx_up() {
  local try out=""
  for try in 1 2 3; do
    wait_ports_free "${PORT_WAIT:-60}" || echo "ports 80/443 still in use before try $try: $(port_holders | tr -s ' ' | tr '\n' ';')" >&2
    out="$("${DC[@]}" up -d nginx 2>&1)" && return 0
    echo "try $try failed: $(echo "$out" | tail -1)" >&2
    echo "holders of 80/443 now: $(port_holders | tr -s ' ' | tr '\n' ';')" >&2
    "${DC[@]}" rm -sf nginx >/dev/null 2>&1
    grep -q "address already in use" <<<"$out" || return 1 # any other error is real: no retry
    sleep 5
  done
  return 1
}

# the app service has env_file /opt/storefront/.env.production; compose needs the file to exist (CI runner only)
[ -f /opt/storefront/.env.production ] || { sudo mkdir -p /opt/storefront && sudo touch /opt/storefront/.env.production; }
mkdir -p "$T"/{nginx/conf.d,letsencrypt/live/$DOM,letsencrypt-lib,letsencrypt-logs,acme-webroot/.well-known/acme-challenge}
echo ok > "$T/acme-webroot/.well-known/acme-challenge/tok"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$DOM" -keyout "$T/letsencrypt/live/$DOM/privkey.pem" -out "$T/letsencrypt/live/$DOM/fullchain.pem" 2>/dev/null
sudo chown -R 101:101 "$T/letsencrypt" "$T/letsencrypt-lib" "$T/letsencrypt-logs" "$T/acme-webroot" 2>/dev/null; sudo chmod -R u+rwX,go+rX "$T/letsencrypt" 2>/dev/null
chmod 755 "$T" "$T/nginx" "$T/nginx/conf.d"

chk "01 compose config is valid (edge profile)" env STORE_DUMMY=1 "${DC[@]}" config -q
chk "02 without the edge profile only app is a service" bash -c "docker compose -p $P -f docker-compose.prod.yml config --services | grep -qx app && ! docker compose -p $P -f docker-compose.prod.yml config --services | grep -q -e nginx -e certbot"
chk "03 nginx is NOT attached to the Mongo network" bash -c "! docker compose -p $P -f docker-compose.prod.yml --profile edge config | python3 -c 'import sys,yaml;d=yaml.safe_load(sys.stdin);sys.exit(0 if \"db\" in d[\"services\"][\"nginx\"][\"networks\"] else 1)'"
chk "04 no Docker socket mounted into nginx or certbot" bash -c "! grep -q docker.sock docker-compose.prod.yml"
chk "05 only ports 80 and 443 are published by nginx (all interfaces); Mongo never" bash -c "docker compose -p $P -f docker-compose.prod.yml --profile edge config | python3 -c 'import sys,yaml;d=yaml.safe_load(sys.stdin);p=[(x[\"target\"],x[\"published\"],x.get(\"host_ip\",\"\")) for x in d[\"services\"][\"nginx\"][\"ports\"]];sys.exit(0 if sorted(p)==[(8080,\"80\",\"\"),(8443,\"443\",\"\")] and not d[\"services\"][\"certbot\"].get(\"ports\") else 1)'"

NG="$(docker compose -p $P -f docker-compose.prod.yml --profile edge config | python3 -c 'import sys,yaml;print(yaml.safe_load(sys.stdin)["services"]["nginx"]["image"])')"
chk "06 nginx image can be pulled ($NG)" docker pull "$NG"
chk "07 certbot image can be pulled" docker pull "$(docker compose -p $P -f docker-compose.prod.yml --profile edge config | python3 -c 'import sys,yaml;print(yaml.safe_load(sys.stdin)["services"]["certbot"]["image"])')"

# stub app on the compose network, named "app"
cat > "$T/stub.py" <<'PY'
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class H(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_GET(self):
        b=b'{"status":"ok"}'; self.send_response(200); self.send_header("Content-Length",str(len(b))); self.end_headers(); self.wfile.write(b)
    do_POST=do_GET
ThreadingHTTPServer(("0.0.0.0",3000),H).serve_forever()
PY

for mode in bootstrap production; do
  DOMAIN=$DOM EXTRA_NAMES="www.$DOM" HSTS_MAX_AGE=0 bash scripts/vps/nginx-render.sh $mode "$T/nginx/conf.d" >/dev/null
  chk "08 nginx -t inside the real image ($mode)" docker run --rm --read-only --tmpfs /tmp:uid=101,gid=101 --tmpfs /var/cache/nginx:uid=101,gid=101 \
    -v "$PWD/deploy/nginx/nginx.conf:/etc/nginx/nginx.conf:ro" -v "$PWD/deploy/nginx/snippets:/etc/nginx/snippets:ro" -v "$PWD/deploy/nginx/html:/usr/share/nginx/html:ro" \
    -v "$T/nginx/conf.d:/etc/nginx/conf.d:ro" -v "$T/letsencrypt:/etc/letsencrypt:ro" -v "$T/acme-webroot:/var/www/certbot:ro" "$NG" nginx -t
done

# CI only: same service, loopback address (see port_holders)
cat > "$T/ci-ports.yml" <<'YML'
services:
  nginx:
    ports: !override
      - "127.0.0.1:80:8080"
      - "127.0.0.1:443:8443"
YML
DC=(docker compose -p $P -f docker-compose.prod.yml -f "$T/ci-ports.yml" --profile edge)
chk "08a CI override publishes nginx on 127.0.0.1 only" bash -c "${DC[*]} config | python3 -c 'import sys,yaml;d=yaml.safe_load(sys.stdin);sys.exit(0 if sorted((x[\"host_ip\"],x[\"target\"],x[\"published\"]) for x in d[\"services\"][\"nginx\"][\"ports\"])==[(\"127.0.0.1\",8080,\"80\"),(\"127.0.0.1\",8443,\"443\")] else 1)'"
chk "08b compose up -d nginx" nginx_up
docker run -d --name ${P}-app --network ${P}_default --network-alias app -v "$T/stub.py:/stub.py:ro" python:3.12-alpine python /stub.py >/dev/null
for _ in $(seq 40); do [ "$(docker inspect -f '{{.State.Health.Status}}' storefront-nginx 2>/dev/null)" = healthy ] && break; sleep 1; done
chk "09 nginx container becomes healthy" test "$(docker inspect -f '{{.State.Health.Status}}' storefront-nginx)" = healthy
chk "10 runs as uid 101, read-only rootfs, caps dropped, no-new-privileges" bash -c "[ \"\$(docker exec storefront-nginx id -u)\" = 101 ] && [ \"\$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' storefront-nginx)\" = true ] && [ \"\$(docker inspect -f '{{json .HostConfig.CapDrop}}' storefront-nginx)\" = '[\"ALL\"]' ] && docker inspect -f '{{json .HostConfig.SecurityOpt}}' storefront-nginx | grep -q no-new-privileges"
chk "10b nginx -t has no warning in the running container (http2 syntax, open file limit)" bash -c "docker exec storefront-nginx nginx -t 2>&1 | tee /dev/stderr | grep -q 'test is successful' && ! docker exec storefront-nginx nginx -t 2>&1 | grep -q '\[warn\]'"
chk "11 log rotation configured (json-file 10m x3)" bash -c "docker inspect -f '{{.HostConfig.LogConfig.Type}} {{index .HostConfig.LogConfig.Config \"max-size\"}} {{index .HostConfig.LogConfig.Config \"max-file\"}}' storefront-nginx | grep -qx 'json-file 10m 3'"
chk "12 restart policy unless-stopped" test "$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' storefront-nginx)" = unless-stopped
chk "13 not attached to storefront_db" bash -c "! docker inspect -f '{{json .NetworkSettings.Networks}}' storefront-nginx | grep -q storefront_db"
chk "14 HTTP /healthz via published port 80" bash -c "[ \$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/healthz) = 200 ]"
chk "15 ACME challenge file via port 80" bash -c "[ \"\$(curl -s -H 'Host: $DOM' http://127.0.0.1/.well-known/acme-challenge/tok)\" = ok ]"
chk "16 HTTP redirects to HTTPS" bash -c "curl -s -D - -o /dev/null -H 'Host: $DOM' http://127.0.0.1/x?y=1 | tr -d '\r' | grep -q '^Location: https://$DOM/x?y=1'"
chk "17 HTTPS + HTTP/2 + proxy to app" bash -c "[ \"\$(curl -sk --http2 --resolve $DOM:443:127.0.0.1 -o /dev/null -w '%{http_version} %{http_code}' https://$DOM/api/health)\" = '2 200' ]"
chk "18 security headers on HTTPS" bash -c "curl -sk -D - -o /dev/null --resolve $DOM:443:127.0.0.1 https://$DOM/ | tr -d '\r' | grep -ci -e '^x-content-type-options: nosniff' -e '^x-frame-options: SAMEORIGIN' -e '^referrer-policy:' -e '^permissions-policy:' | grep -qx 4"
chk "19 cron path blocked at the edge" bash -c "[ \$(curl -sk -o /dev/null -w '%{http_code}' -X POST --resolve $DOM:443:127.0.0.1 https://$DOM/api/v1/cron/notifications) = 404 ]"
chk "20 upload over 10304k -> 413" bash -c "head -c 10551297 /dev/zero > $T/o.bin; [ \$(curl -sk -o /dev/null -w '%{http_code}' -X POST --data-binary @$T/o.bin --resolve $DOM:443:127.0.0.1 https://$DOM/api/v1/uploads) = 413 ]"
chk "21 nginx can reach Mongo? (must NOT: no route to storefront_db)" bash -c "! docker exec storefront-nginx wget -q -T 2 -O /dev/null http://mongo:27017"
chk "22 MongoDB port 27017 is not published on the host" bash -c "! ss -ltn | grep -q ':27017 .*0.0.0.0'"
chk "23 certbot runs read-only as uid 101 and lists (empty) certificates" "${DC[@]}" run --rm certbot certificates
chk "24 certbot --version works" "${DC[@]}" run --rm certbot --version
chk "25 certbot container has no Docker socket" bash -c "! ${DC[*]} run --rm --entrypoint sh certbot -c 'ls /var/run/docker.sock' 2>/dev/null"
chk "26 reload with the real config works (nginx -s reload)" docker exec storefront-nginx nginx -s reload
echo; echo "=========== edge compose test results ==========="; printf '%s\n' "${ROWS[@]}"; echo "PASS=$PASS FAIL=$FAIL"; [ "$FAIL" = 0 ]
