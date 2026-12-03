#!/usr/bin/env bash
# Phase 6.1 — READ-ONLY VPS preflight for the MongoDB rollout.
# It does NOT create/remove containers, volumes, networks or files (except its own report file), does NOT pull images,
# does NOT touch the host mongod (no connection to it; only /proc, its config file and the size of its data directory).
#
#   sudo bash scripts/vps/preflight.sh                       # full report, mirror docker.arvancloud.ir
#   sudo bash scripts/vps/preflight.sh --mirror HOST         # another registry/mirror host
#   sudo bash scripts/vps/preflight.sh --no-mirror           # skip the network test
#   sudo bash scripts/vps/preflight.sh --image-tag 8.0.4
#   (--http is for the offline fixture test only)
# The report is also saved (0600) to $PREFLIGHT_OUT or ./preflight-<UTC time>.txt. It contains no secrets
# (command lines are masked); it does contain the server IP, which you already know.
set -uo pipefail
HERE="$(cd "$(dirname "$0")/../.." && pwd)"
MIRROR="docker.arvancloud.ir"; TAG="8.0.4"; REPO_PATH="library/mongo"; DO_MIRROR=1; SCHEME=https
while [ $# -gt 0 ]; do case "$1" in --mirror) MIRROR="$2"; shift;; --no-mirror) DO_MIRROR=0;; --http) SCHEME=http;; --image-tag) TAG="$2"; shift;; *) echo "unknown option $1" >&2; exit 1;; esac; shift; done
OUT="${PREFLIGHT_OUT:-$PWD/preflight-$(date -u +%Y%m%dT%H%M%SZ).txt}"; umask 077; : > "$OUT"; exec > >(tee -a "$OUT") 2>&1
sec() { echo; echo "================ $* ================"; }
run() { echo "\$ $*"; timeout "${RUN_TIMEOUT:-25}" "$@" 2>&1 | sed 's/^/    /'; }
runsh() { echo "\$ $1"; timeout "${RUN_TIMEOUT:-25}" bash -c "$1" 2>&1 | sed 's/^/    /'; }
mask() { sed -E 's/((-{1,2}(password|pwd|keyFile|sslPEMKeyPassword)[= ])|(password[=:] *))[^ ]+/\1***/Ig'; }
have() { command -v "$1" >/dev/null 2>&1; }

echo "VPS PREFLIGHT (read-only) $(date -u +%FT%TZ)  host=$(hostname)  tag=$TAG  mirror=$([ $DO_MIRROR = 1 ] && echo $MIRROR || echo skipped)"
[ "$(id -u)" = 0 ] || echo "NOTE: not root. Some sections (iptables, docker, du of data dirs) may be incomplete. Re-run with sudo."

sec "1. SYSTEM"
run uname -srm; runsh ". /etc/os-release; echo \$PRETTY_NAME"; have systemd-detect-virt && run systemd-detect-virt
echo "CPUs: $(nproc)  load: $(cut -d' ' -f1-3 /proc/loadavg)  uptime: $(uptime -p)"
run timedatectl show -p Timezone -p NTPSynchronized -p TimeUSec 2>/dev/null

sec "2. MEMORY"
runsh "grep -E '^(MemTotal|MemFree|MemAvailable|Buffers|Cached|SwapTotal|SwapFree|Dirty|Committed_AS|CommitLimit|AnonHugePages):' /proc/meminfo"
run free -m; run swapon --show
runsh "sysctl vm.swappiness vm.overcommit_memory vm.max_map_count vm.dirty_ratio vm.dirty_background_ratio 2>/dev/null"
runsh "echo THP enabled: \$(cat /sys/kernel/mm/transparent_hugepage/enabled 2>/dev/null); echo THP defrag: \$(cat /sys/kernel/mm/transparent_hugepage/defrag 2>/dev/null)"
echo "  (MongoDB 8.0 wants vm.max_map_count >= 102400 [Ubuntu default 65530 => startup warning] and THP not set to 'never'.)"
echo "-- top 12 processes by resident memory (RSS MiB) --"
ps -eo rss=,vsz=,user=,comm=,args= --sort=-rss | head -12 | awk '{rss=$1/1024; $1=""; $2=""; printf "    %8.0f MiB  ", rss; print substr($0,1,150)}' | mask
echo "-- memory by user --"
ps -eo user=,rss= | awk '{a[$1]+=$2} END{for(u in a) printf "    %-14s %8.0f MiB\n", u, a[u]/1024}' | sort -k2 -nr | head -8
have docker && { echo "-- running containers (live) --"; timeout 25 docker stats --no-stream --format '    {{.Name}}: mem {{.MemUsage}} ({{.MemPerc}}), cpu {{.CPUPerc}}' 2>&1 | head -10; }

sec "3. HOST mongod (NOT touched: /proc + config file + data size only)"
FOUND=0
for d in /proc/[0-9]*; do
  pid="${d#/proc/}"; [ "$(cat "$d/comm" 2>/dev/null || true)" = "mongod" ] || continue
  if grep -qE 'docker|containerd|kubepods' "$d/cgroup" 2>/dev/null; then echo "mongod pid $pid is containerized (skipped)"; continue; fi
  FOUND=1; args="$(tr '\0' ' ' < "$d/cmdline" 2>/dev/null | mask)"
  echo "pid $pid  user $(stat -c %U "$d" 2>/dev/null)  RSS $(( $(awk '/^VmRSS:/{print $2}' "$d/status") / 1024 )) MiB  Swap $(( $(awk '/^VmSwap:/{print $2}' "$d/status") / 1024 )) MiB  threads $(awk '/^Threads:/{print $2}' "$d/status")"
  echo "  cmdline: $args"
  cfg="$(printf '%s' "$args" | sed -n 's/.*\(--config\|-f\)[= ]\([^ ]*\).*/\2/p')"; [ -z "$cfg" ] && [ -r /etc/mongod.conf ] && cfg=/etc/mongod.conf
  if [ -n "$cfg" ] && [ -r "$cfg" ]; then echo "  config $cfg (only relevant keys):"; grep -nE '^[[:space:]]*(dbPath|cacheSizeGB|bindIp|bindIpAll|port|authorization|engine|replSetName|oplogSizeMB|journal|enabled):' "$cfg" | sed 's/^/    /'; fi
  dbpath="$(printf '%s' "$args" | sed -n 's/.*--dbpath[= ]\([^ ]*\).*/\1/p')"
  [ -z "$dbpath" ] && [ -n "$cfg" ] && dbpath="$(sed -n 's/^[[:space:]]*dbPath:[[:space:]]*\([^ #]*\).*/\1/p' "$cfg" | head -1)"
  [ -n "$dbpath" ] && echo "  data dir $dbpath: $(du -sm "$dbpath" 2>/dev/null | cut -f1) MiB on disk"
  echo "  listening: $(ss -ltnpH 2>/dev/null | grep "pid=$pid," | awk '{print $4}' | tr '\n' ' ')"
done
[ "$FOUND" = 1 ] || echo "no host mongod found"
echo "  OPTIONAL, run yourself ONLY if you have its credentials (read-only, shows the real WiredTiger cache use):"
echo "    mongosh --quiet --eval 'const c=db.serverStatus().wiredTiger.cache; printjson({maxBytes:c[\"maximum bytes configured\"], inCacheBytes:c[\"bytes currently in the cache\"], dirtyBytes:c[\"tracked dirty bytes in the cache\"]})'"

sec "4. SIZING (same method as mongo-sizing.sh; three honest views)"
for mode in conservative bounded measured; do
  echo "-- mode: $mode --"; MONGO_SIZING_MODE=$mode bash "$HERE/scripts/vps/mongo-sizing.sh" 2>&1 | sed 's/^/    /' | grep -vE '^    MONGO_(WT_CACHE_GB|MEM_LIMIT|SIZING_BUDGET_MB)='
done

sec "5. DOCKER"
if have docker; then
  run docker --version; run docker compose version
  runsh "docker info --format 'ServerVersion={{.ServerVersion}} Driver={{.Driver}} Root={{.DockerRootDir}} CgroupDriver={{.CgroupDriver}} CgroupVersion={{.CgroupVersion}} LiveRestore={{.LiveRestoreEnabled}} LogDriver={{.LoggingDriver}} Containers={{.Containers}} Running={{.ContainersRunning}} Images={{.Images}} Mirrors={{.RegistryConfig.Mirrors}} SecurityOptions={{.SecurityOptions}}'"
  runsh "cat /etc/docker/daemon.json 2>/dev/null"
  runsh "docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'"
  runsh "docker network ls --format 'table {{.Name}}\t{{.Driver}}\t{{.Scope}}'"
  runsh "docker volume ls --format 'table {{.Name}}\t{{.Driver}}'"
  runsh "docker images --format 'table {{.Repository}}\t{{.Tag}}\t{{.Size}}'"
  run docker system df
  echo "-- name conflicts with what docker-compose.mongo.yml would create --"
  for n in storefront-mongo; do docker ps -a --format '{{.Names}}' | grep -qx "$n" && echo "  CONFLICT: container $n exists" || echo "  ok: no container $n"; done
  for n in storefront_db; do docker network ls --format '{{.Name}}' | grep -qx "$n" && echo "  CONFLICT: network $n exists" || echo "  ok: no network $n"; done
  for n in storefront_mongo_data storefront_mongo_config; do docker volume ls --format '{{.Name}}' | grep -qx "$n" && echo "  CONFLICT: volume $n exists" || echo "  ok: no volume $n"; done
  echo "-- compose file syntax (no daemon changes, dummy values) --"
  if [ -f "$HERE/docker-compose.mongo.yml" ]; then
    echo "\$ docker compose -f docker-compose.mongo.yml config -q   (dummy env)"
    env MONGO_IMAGE=dummy:0 MONGO_WT_CACHE_GB=1 MONGO_MEM_LIMIT=2g MONGO_KEYFILE=/dev/null timeout 25 docker compose -f "$HERE/docker-compose.mongo.yml" config -q 2>&1 | sed 's/^/    /'; echo "    exit=${PIPESTATUS[0]}"
  fi
else echo "docker not found"; fi
runsh "systemctl is-active docker; systemctl is-enabled docker"
runsh "cat /sys/fs/cgroup/cgroup.controllers 2>/dev/null"

sec "6. DISK"
run df -hT / /var/lib/docker /opt; run df -i / ; run lsblk -o NAME,SIZE,TYPE,MOUNTPOINT,ROTA,FSTYPE
runsh "findmnt -no SOURCE,FSTYPE,OPTIONS /var/lib/docker 2>/dev/null || findmnt -no SOURCE,FSTYPE,OPTIONS /"
RUN_TIMEOUT=60 runsh "du -sm /var/lib/docker /opt/storefront 2>/dev/null"

sec "7. NETWORK, FIREWALL, PORTS"
run ip -br addr; run ip route
echo "-- listening TCP sockets --"; ss -ltnpH 2>/dev/null | awk '{printf "    %-26s %s\n", $4, $6}'
echo "-- anything on 27017? --"; ss -ltnpH 'sport = :27017' 2>/dev/null | sed 's/^/    /'
runsh "ufw status verbose 2>&1 | head -25"
runsh "iptables -S INPUT 2>&1 | head -15; echo ...; iptables -S DOCKER-USER 2>&1 | head -8"
runsh "iptables -t nat -S DOCKER 2>&1 | head -12"
runsh "sysctl net.ipv4.ip_forward net.ipv4.conf.all.route_localnet 2>/dev/null"
PUB="$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -1)"
if [ -n "$PUB" ]; then
  echo "-- self-reachability on the public address $PUB (a connection that SUCCEEDS on 3000 means Docker bypasses ufw for the app) --"
  for port in 22 80 443 3000 27017; do if timeout 3 bash -c "</dev/tcp/$PUB/$port" 2>/dev/null; then echo "    $PUB:$port OPEN"; else echo "    $PUB:$port closed"; fi; done
fi
runsh "resolvectl status 2>/dev/null | grep -E 'DNS Servers|Current DNS' | head -4"

sec "8. IMAGE MIRROR  (HEAD/GET only; nothing is pulled or stored)"
if [ "$DO_MIRROR" = 1 ] && have curl && have python3; then
  H="$MIRROR"; ACC="application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json"
  echo "-- GET https://$H/v2/ --"; HDR="$(curl -sS -m 20 -D - -o /dev/null "$SCHEME://$H/v2/" 2>&1)"; echo "$HDR" | sed 's/^/    /' | tr -d '\r' | head -8
  WWW="$(echo "$HDR" | tr -d '\r' | grep -i '^www-authenticate:' | head -1)"
  REALM="$(printf '%s' "$WWW" | sed -n 's/.*realm="\([^"]*\)".*/\1/p')"; SERVICE="$(printf '%s' "$WWW" | sed -n 's/.*service="\([^"]*\)".*/\1/p')"
  TOKEN=""; if [ -n "$REALM" ]; then
    echo "-- anonymous pull token from $REALM (service=$SERVICE) --"
    TOKEN="$(curl -sS -m 20 "$REALM?service=$SERVICE&scope=repository:$REPO_PATH:pull" | python3 -c 'import sys,json
try: d=json.load(sys.stdin); print(d.get("token") or d.get("access_token") or "")
except Exception: print("")')"; echo "    token: $([ -n "$TOKEN" ] && echo "obtained (${#TOKEN} chars, not printed)" || echo "NOT obtained")"; fi
  AUTHH=(); [ -n "$TOKEN" ] && AUTHH=(-H "Authorization: Bearer $TOKEN")
  echo "-- manifest HEAD $REPO_PATH:$TAG --"
  MH="$(curl -sS -m 25 -I "${AUTHH[@]}" -H "Accept: $ACC" "$SCHEME://$H/v2/$REPO_PATH/manifests/$TAG" 2>&1 | tr -d '\r')"; echo "$MH" | grep -iE '^(HTTP|content-type|docker-content-digest|content-length)' | sed 's/^/    /'
  IDX="$(curl -sS -m 25 "${AUTHH[@]}" -H "Accept: $ACC" "$SCHEME://$H/v2/$REPO_PATH/manifests/$TAG" 2>/dev/null)"
  PLAT="$(printf '%s' "$IDX" | python3 -c 'import sys,json
try:
    d=json.load(sys.stdin)
    if "manifests" in d:
        m=[x for x in d["manifests"] if x.get("platform",{}).get("os")=="linux" and x.get("platform",{}).get("architecture")=="amd64"]
        print(m[0]["digest"] if m else "")
    elif "layers" in d: print("SELF")
except Exception: print("")')"
  if [ -n "$PLAT" ]; then
    [ "$PLAT" = SELF ] && MAN="$IDX" || MAN="$(curl -sS -m 25 "${AUTHH[@]}" -H "Accept: $ACC" "$SCHEME://$H/v2/$REPO_PATH/manifests/$PLAT" 2>/dev/null)"
    LAYER="$(printf '%s' "$MAN" | python3 -c 'import sys,json
d=json.load(sys.stdin); L=d.get("layers",[]); b=max(L,key=lambda x:x["size"]); print(b["digest"], b["size"], len(L), sum(x["size"] for x in L))' 2>/dev/null)"
    set -- $LAYER; if [ -n "${1:-}" ]; then
      echo "    linux/amd64 image: ${3:-?} layers, compressed total $(( ${4:-0} / 1048576 )) MiB, largest layer $(( ${2:-0} / 1048576 )) MiB"
      echo "-- download speed test: first 20 MiB of the largest layer (discarded) --"
      curl -sS -m 90 -L "${AUTHH[@]}" -r 0-20971519 -o /dev/null -w "    http=%{http_code} downloaded=%{size_download}B time=%{time_total}s speed=%{speed_download}B/s\n" "$SCHEME://$H/v2/$REPO_PATH/blobs/$1" 2>&1 | tail -2
      echo "    estimated full pull ~ $(awk -v t="${4:-0}" 'BEGIN{printf "%d MiB of layers", t/1048576}') (time = size / speed above)"
    else echo "    could not read the layer list"; fi
  else echo "    could not resolve the linux/amd64 manifest (see headers above). Fallback: build the image elsewhere and use docker save | scp."; fi
else echo "skipped (--no-mirror, or curl/python3 missing)"; fi

sec "9. SUMMARY LINES TO PASTE BACK (no secrets)"
echo "MemTotal_MiB=$(( $(awk '/^MemTotal:/{print $2}' /proc/meminfo) / 1024 )) MemAvailable_MiB=$(( $(awk '/^MemAvailable:/{print $2}' /proc/meminfo) / 1024 )) Swap_MiB=$(( $(awk '/^SwapTotal:/{print $2}' /proc/meminfo) / 1024 ))"
echo "report saved to: $OUT"
