#!/usr/bin/env bash
# F3 (Phase 9) — runtime test of the persistent Next.js image cache volume with the REAL built image.
# Mirrors docker-compose.prod.yml (init step flags + app mount). Isolated: own volumes/containers, random port, local public image
# (no ParsPack, no MongoDB, no Production). Usage: image-cache-volume-test.sh <image>
set -uo pipefail
IMG="${1:?image}"; R="imgcache$$"; PORT="${PORT:-3197}"
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); echo "PASS  $*"; }
bad() { FAIL=$((FAIL+1)); echo "FAIL  $*"; echo "::error title=image-cache-volume::$*"; }
cleanup() { docker rm -f ${R}-a ${R}-b ${R}-c ${R}-n1 ${R}-n2 >/dev/null 2>&1; docker volume rm -f ${R}-vol ${R}-raw >/dev/null 2>&1; rm -f /tmp/${R}.env; }
trap cleanup EXIT
cat > /tmp/${R}.env <<ENV
NEXT_PUBLIC_APP_URL=http://127.0.0.1:$PORT
NEXT_PUBLIC_NESHAN_API_KEY=smoke-dummy
MONGODB_URI=mongodb://127.0.0.1:1/smoke_dummy
AUTH_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
OTP_HASH_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
FTP_HOST=smoke-dummy
FTP_PORT=21
FTP_USER=smoke-dummy
FTP_PASSWORD=smoke-dummy
FTP_ROOT_DIR=/smoke-dummy
FTP_PUBLIC_BASE_URL=https://media.example.invalid
SMS_IR_API_KEY=smoke-dummy
SMS_IR_LINE_NUMBER=smoke-dummy
SMS_IR_OTP_TEMPLATE_ID=smoke-dummy
ZARINPAL_MERCHANT_ID=smoke-dummy
ZARINPAL_MODE=sandbox
ENV
URL="http://127.0.0.1:$PORT/_next/image?url=%2Fimages%2Fnotifications-chat-bg.jpg&w=640&q=75"
start_app() { # name, volume-or-empty
  local v=(); [ -n "$2" ] && v=(-v "$2:/app/.next/cache/images")
  docker run -d --name "$1" --env-file /tmp/${R}.env -p 127.0.0.1:$PORT:3000 --cap-drop ALL --security-opt no-new-privileges:true "${v[@]}" "$IMG" >/dev/null
  for _ in $(seq 1 40); do [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:$PORT/api/health)" = 200 ] && return 0; sleep 2; done
  docker logs --tail 30 "$1"; return 1
}
hdr() { curl -s -D - -o /tmp/${R}.img "$URL" | tr -d '\r'; }
cstat() { hdr | awk -F': ' 'tolower($1)=="x-nextjs-cache"{print $2}'; }

# 0) the image has no images dir and /app/.next/cache is owned by 1001 (why a plain volume is root-owned)
[ "$(docker run --rm --entrypoint sh "$IMG" -c 'test -e /app/.next/cache/images && echo yes || echo no')" = no ] && ok "00 image has no /app/.next/cache/images (volume cannot inherit ownership)" || bad "00 image already has images dir"

# 1) negative control: a raw new volume is root-owned and uid 1001 cannot write
docker volume create ${R}-raw >/dev/null
o="$(docker run --rm -v ${R}-raw:/c --entrypoint stat "$IMG" -c %u:%g /c)"
[ "$o" = "0:0" ] && ok "01 raw new volume is root-owned ($o)" || bad "01 raw volume owner $o"
docker run --rm -u 1001:1001 -v ${R}-raw:/c --entrypoint touch "$IMG" /c/x >/dev/null 2>&1 && bad "02 uid 1001 could write a raw volume" || ok "02 uid 1001 cannot write a raw volume (init step is needed)"

# 3) init step exactly as in docker-compose.prod.yml
docker volume create ${R}-vol >/dev/null
docker run --rm --user 0:0 --network none --read-only --cap-drop ALL --cap-add CHOWN --security-opt no-new-privileges:true \
  -v ${R}-vol:/cache --entrypoint chown "$IMG" 1001:1001 /cache && ok "03 init step (CAP_CHOWN only) succeeded" || bad "03 init step failed"
docker run --rm --user 0:0 --network none --read-only --cap-drop ALL --cap-add CHOWN --security-opt no-new-privileges:true \
  -v ${R}-vol:/cache --entrypoint chown "$IMG" 1001:1001 /cache && ok "04 init step is idempotent (second run)" || bad "04 init step second run failed"
o="$(docker run --rm -v ${R}-vol:/c --entrypoint stat "$IMG" -c %u:%g /c)"
[ "$o" = "1001:1001" ] && ok "05 volume root owner is 1001:1001" || bad "05 volume owner $o"

# 6) app with the volume: MISS then HIT, files written as 1001
start_app ${R}-a ${R}-vol && ok "06 app healthy with the volume mounted" || bad "06 app not healthy"
s1="$(cstat)"; s2="$(cstat)"
[ "$s1" = MISS ] && [ "$s2" = HIT ] && ok "07 optimizer MISS then HIT ($s1 -> $s2)" || bad "07 expected MISS,HIT got '$s1','$s2'"
head -c 3 /tmp/${R}.img | od -An -tx1 | grep -qi 'ff d8\|52 49\|89 50' && ok "08 response is a real image" || bad "08 response is not an image"
files="$(docker run --rm -v ${R}-vol:/c --entrypoint sh "$IMG" -c 'find /c -type f | wc -l; find /c -type f ! -user 1001 | wc -l')"
n="$(echo "$files" | sed -n 1p)"; foreign="$(echo "$files" | sed -n 2p)"
[ "${n:-0}" -ge 1 ] && [ "$foreign" = 0 ] && ok "09 $n cache file(s) in the volume, all owned by 1001" || bad "09 files=$n foreign=$foreign"
before="$(docker run --rm -v ${R}-vol:/c --entrypoint sh "$IMG" -c 'find /c -type f -exec stat -c "%n %Y %s" {} + | sort')"

# 10) other Next paths unaffected
m="$(docker inspect -f '{{range .Mounts}}{{.Destination}} {{end}}' ${R}-a)"
[ "$m" = "/app/.next/cache/images " ] && ok "10 only /app/.next/cache/images is mounted" || bad "10 mounts: $m"
c="$(docker exec ${R}-a sh -c 'ls /app/.next/server/app | wc -l; ls /app/.next/static | wc -l')"
[ "$(echo "$c" | sed -n 1p)" -gt 0 ] && [ "$(echo "$c" | sed -n 2p)" -gt 0 ] && ok "11 /app/.next/server/app and /app/.next/static still hold build files" || bad "11 build dirs empty: $c"

# 12) recreate the container (new container, same volume): cache must survive and be served as HIT without rewriting
docker rm -f ${R}-a >/dev/null
start_app ${R}-b ${R}-vol && ok "12 recreated container healthy" || bad "12 recreated container not healthy"
s3="$(cstat)"
[ "$s3" = HIT ] && ok "13 first request after recreate is HIT (cache persisted)" || bad "13 expected HIT after recreate, got '$s3'"
after="$(docker run --rm -v ${R}-vol:/c --entrypoint sh "$IMG" -c 'find /c -type f -exec stat -c "%n %Y %s" {} + | sort')"
[ "$before" = "$after" ] && ok "14 cache files unchanged by the recreate (not re-generated)" || bad "14 cache files changed after recreate"
docker rm -f ${R}-b >/dev/null

# 15) control without volume: recreate loses the cache (proves the test can detect loss)
start_app ${R}-n1 "" >/dev/null; cstat >/dev/null; k1="$(cstat)"; docker rm -f ${R}-n1 >/dev/null
start_app ${R}-n2 "" >/dev/null; k2="$(cstat)"
[ "$k1" = HIT ] && [ "$k2" = MISS ] && ok "15 control (no volume): HIT before recreate, MISS after ($k1 -> $k2)" || bad "15 control got '$k1','$k2'"

echo "=========== F3 image-cache volume: PASS=$PASS FAIL=$FAIL"; [ "$FAIL" = 0 ]
