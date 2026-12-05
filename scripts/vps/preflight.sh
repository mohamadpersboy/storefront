#!/usr/bin/env bash
# Phase 6.1.1 — READ-ONLY, HARDENED VPS preflight for the MongoDB rollout.
#
#   sudo bash scripts/vps/preflight.sh [options]
#
# What it never does: create/remove containers, networks or volumes; pull images; change Docker, firewall, sysctl, THP or services;
# connect to the host mongod; read /opt/storefront/secrets; print environment variables.
# What it writes: ONE report file, outside any git repository, mode 0600 (see "Report" below).
#
# SAFE DEFAULTS (nothing below runs unless you ask for it):
#   --compose-check     also run `docker compose config -q` with dummy values (parse-only; contacts nothing)
#   --blob-test         also download (and discard) the first 20 MiB of the largest image layer for a speed estimate
#   --probe-ports L     TCP connect probes to this machine's own public address. Default: 80,443,3000,27017
#                       (22 is NEVER probed unless you list it: a bare SSH connect writes an sshd "preauth" log line)
# OTHER OPTIONS
#   --no-probe          skip the TCP probes        --no-mirror        skip every registry request
#   --mirror HOST       registry/mirror host (default docker.arvancloud.ir)       --image-tag TAG   (default 8.0.4)
#   --print-report-path print where the report would go and exit (writes nothing)
# EXTERNAL NETWORK EFFECTS
#   registry (unless --no-mirror): GET /v2/, an anonymous auth request, manifest GET. With --blob-test: one ranged GET of 20 MiB.
#   probes: a TCP SYN to <own public IP>:<port> and an immediate close; may appear in firewall/IDS logs. No payload is sent.
# REPORT
#   default: /root/vps-preflight/preflight-<UTC>.txt (non-root: $XDG_STATE_HOME or ~/.local/state/vps-preflight), dir 0700, file 0600.
#   PREFLIGHT_DIR=<dir> changes the directory; PREFLIGHT_OUT=<file> sets the file. Both must be absolute, outside any git
#   repository, in a directory that is not group/world-writable and is owned by root or you; the file must not exist
#   (never overwritten, symlinks refused).
# WHAT IS PRINTED ABOUT PROCESSES / DOCKER CONFIG (allowlists, not regex masking of arbitrary text)
#   processes: PID, user, executable name (kernel `comm`), RSS, CPU, threads. NEVER command-line arguments.
#   host mongod: only --dbpath/--port/--bind_ip/--wiredTigerCacheSizeGB/--replSet/--config values that match a strict pattern.
#   /etc/docker/daemon.json: only approved non-secret fields; other keys are listed BY NAME ONLY, values never printed.
#   Defence in depth: the whole output also passes a redaction filter (URI credentials, token/password/secret/api-key values,
#   Bearer/Basic headers). The filter is a safety net, not the primary control.
set -uo pipefail
HERE="$(cd "$(dirname "$0")/../.." && pwd)"
MIRROR="docker.arvancloud.ir"; TAG="8.0.4"; REPO_PATH="library/mongo"; DO_MIRROR=1; SCHEME=https
DO_COMPOSE=0; DO_BLOB=0; DO_PROBE=1; PROBE_PORTS="80,443,3000,27017"; PRINT_PATH=0
while [ $# -gt 0 ]; do case "$1" in
  --mirror) MIRROR="$2"; shift;; --no-mirror) DO_MIRROR=0;; --image-tag) TAG="$2"; shift;; --http) SCHEME=http;;
  --compose-check) DO_COMPOSE=1;; --blob-test) DO_BLOB=1;; --no-probe) DO_PROBE=0;;
  --probe-ports) PROBE_PORTS="$2"; shift;; --print-report-path) PRINT_PATH=1;;
  -h|--help) sed -n '2,36p' "$0" | sed 's/^# \{0,1\}//'; exit 0;;
  *) echo "unknown option $1 (see --help)" >&2; exit 1;; esac; shift; done
case "$PROBE_PORTS" in *[!0-9,]*|"") echo "--probe-ports must be digits and commas (e.g. 80,443)" >&2; exit 1;; esac
IFS=, read -r -a PORTS <<<"$PROBE_PORTS"; for p in "${PORTS[@]}"; do { [ -n "$p" ] && [ "$p" -ge 1 ] && [ "$p" -le 65535 ]; } 2>/dev/null || { echo "bad port '$p'" >&2; exit 1; }; done

# ---------------------------------------------------------------- report file (outside git, 0600, never overwritten)
die() { echo "REFUSED: $*" >&2; exit 2; }
check_dir() { # $1 = directory that must hold the report
  local d="$1" m o real
  [[ "$d" = /* ]] || die "report directory must be an absolute path: $d"
  [ -d "$d" ] || die "report directory does not exist: $d"
  real="$(realpath -e "$d" 2>/dev/null)" || die "cannot resolve $d"
  m="$(stat -c %a "$real")"; (( 8#$m & 8#022 )) && die "$real is group/world-writable (mode $m); use a private directory"
  o="$(stat -c %u "$real")"; { [ "$o" = 0 ] || [ "$o" = "$(id -u)" ]; } || die "$real is owned by uid $o (must be root or you)"
  git -C "$real" rev-parse --is-inside-work-tree >/dev/null 2>&1 && die "$real is inside a git repository"
  case "$real/" in "$HERE"/*) die "$real is inside the repository $HERE";; esac
  echo "$real"
}
if [ "$(id -u)" = 0 ]; then BASEDIR="${PREFLIGHT_DIR:-/root/vps-preflight}"; else BASEDIR="${PREFLIGHT_DIR:-${XDG_STATE_HOME:-${HOME:-/nonexistent}/.local/state}/vps-preflight}"; fi
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
if [ -n "${PREFLIGHT_OUT:-}" ]; then
  [[ "$PREFLIGHT_OUT" = /* ]] || die "PREFLIGHT_OUT must be an absolute path"
  [ -e "$PREFLIGHT_OUT" ] || [ -L "$PREFLIGHT_OUT" ] && die "$PREFLIGHT_OUT already exists (never overwritten; symlinks refused)"
  OUTDIR="$(check_dir "$(dirname "$PREFLIGHT_OUT")")" || exit 2; OUT="$OUTDIR/$(basename "$PREFLIGHT_OUT")"
else
  if [ "$PRINT_PATH" = 1 ] && [ ! -d "$BASEDIR" ]; then OUT="$BASEDIR/preflight-$STAMP.txt"
  else
    [ -d "$BASEDIR" ] || { [[ "$BASEDIR" = /* ]] || die "PREFLIGHT_DIR must be absolute"; (umask 077; mkdir -p "$BASEDIR") || die "cannot create $BASEDIR"; chmod 700 "$BASEDIR"; }
    OUTDIR="$(check_dir "$BASEDIR")" || exit 2; OUT="$OUTDIR/preflight-$STAMP.txt"
  fi
fi
[ "$PRINT_PATH" = 1 ] && { echo "$OUT"; exit 0; }
( umask 077; set -C; : > "$OUT" ) 2>/dev/null || die "cannot create $OUT (it may already exist)"; chmod 600 "$OUT"

# ---------------------------------------------------------------- output filter (defence in depth) + helpers
redact() {
  sed -E \
    -e 's#([A-Za-z][A-Za-z0-9+.-]*://)[^/@[:space:]]+@#\1***@#g' \
    -e 's#((--?)?(access[_-]?token|auth[_-]?token|token|api[_-]?key|apikey|secret|password|passwd|pwd|passphrase)[=: ]+)[^[:space:],;"'"'"']+#\1***#Ig' \
    -e 's#(Bearer|Basic)[[:space:]]+[A-Za-z0-9._~+/=-]{8,}#\1 ***#Ig'
}
exec > >(redact | tee -a "$OUT") 2>&1
sec() { echo; echo "================ $* ================"; }
run() { echo "\$ $*"; timeout "${RUN_TIMEOUT:-25}" "$@" 2>&1 | sed 's/^/    /'; }
runsh() { echo "\$ $1"; timeout "${RUN_TIMEOUT:-25}" bash -c "$1" 2>&1 | sed 's/^/    /'; }
have() { command -v "$1" >/dev/null 2>&1; }
SAFE_VAL='^[A-Za-z0-9_./,:-]{1,120}$'   # the only shape a printed value may have
safe() { [[ "$1" =~ $SAFE_VAL ]] && printf '%s' "$1" || printf '<not printed>'; }

echo "VPS PREFLIGHT (read-only, hardened) $(date -u +%FT%TZ)  host=$(hostname)  tag=$TAG"
echo "options: compose-check=$([ $DO_COMPOSE = 1 ] && echo ON || echo off)  blob-test=$([ $DO_BLOB = 1 ] && echo ON || echo off)  mirror=$([ $DO_MIRROR = 1 ] && echo $MIRROR || echo skipped)  probes=$([ $DO_PROBE = 1 ] && echo "$PROBE_PORTS" || echo off)"
echo "report: $OUT (mode $(stat -c %a "$OUT"))"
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
echo "-- top 12 processes by resident memory: PID, user, executable name, RSS, CPU, threads (arguments are NEVER printed) --"
ps -eo pid=,user=,rss=,pcpu=,nlwp=,comm= --sort=-rss 2>/dev/null | head -12 | awk '{ c=$6; for(i=7;i<=NF;i++) c=c" "$i; printf "    pid %-7s user %-12s %-22s RSS %6.0f MiB  cpu %5s%%  threads %s\n", $1, $2, substr(c,1,22), $3/1024, $4, $5 }' | tr -cd '\11\12\15\40-\176'
echo "-- memory by user --"
ps -eo user=,rss= 2>/dev/null | awk '{a[$1]+=$2} END{for(u in a) printf "    %-14s %8.0f MiB\n", u, a[u]/1024}' | sort -k2 -nr | head -8
have docker && { echo "-- running containers (live) --"; timeout 25 docker stats --no-stream --format '    {{.Name}}: mem {{.MemUsage}} ({{.MemPerc}}), cpu {{.CPUPerc}}' 2>&1 | head -10; }

sec "3. HOST mongod (NOT connected to: /proc + allowlisted flags + allowlisted config keys + data size only)"
FOUND=0
for d in /proc/[0-9]*; do
  pid="${d#/proc/}"; [ "$(cat "$d/comm" 2>/dev/null || true)" = "mongod" ] || continue
  if grep -qE 'docker|containerd|kubepods' "$d/cgroup" 2>/dev/null; then echo "mongod pid $pid is containerized (skipped)"; continue; fi
  FOUND=1
  echo "pid $pid  user $(stat -c %U "$d" 2>/dev/null)  RSS $(( $(awk '/^VmRSS:/{print $2}' "$d/status") / 1024 )) MiB  Swap $(( $(awk '/^VmSwap:/{print $2}' "$d/status") / 1024 )) MiB  threads $(awk '/^Threads:/{print $2}' "$d/status")"
  mapfile -d '' -t ARGV < "$d/cmdline" 2>/dev/null || ARGV=()
  dbpath=""; cfg=""; shown=0; total=$(( ${#ARGV[@]} > 0 ? ${#ARGV[@]} - 1 : 0 ))
  echo "  allowlisted startup flags (every other argument is deliberately NOT printed):"
  for ((i=1; i<${#ARGV[@]}; i++)); do
    a="${ARGV[$i]}"; k="${a%%=*}"; v=""
    case "$k" in
      --dbpath|--wiredTigerCacheSizeGB|--port|--bind_ip|--replSet|--config|-f)
        if [[ "$a" == *=* ]]; then v="${a#*=}"; else v="${ARGV[$((i+1))]:-}"; i=$((i+1)); fi
        echo "    $k $(safe "$v")"; shown=$((shown+1))
        [ "$k" = "--dbpath" ] && dbpath="$v"; { [ "$k" = "--config" ] || [ "$k" = "-f" ]; } && cfg="$v";;
      --bind_ip_all|--auth) echo "    $k"; shown=$((shown+1));;
    esac
  done
  echo "    ($((total - shown)) other argument(s) not printed)"
  [ -z "$cfg" ] && [ -r /etc/mongod.conf ] && cfg=/etc/mongod.conf
  if [ -n "$cfg" ] && [ -r "$cfg" ]; then
    echo "  config $cfg (allowlisted keys, values must look harmless):"
    awk -F: '/^[[:space:]]*(dbPath|cacheSizeGB|bindIp|bindIpAll|port|authorization|engine|replSetName|oplogSizeMB|enabled):/ {k=$1; gsub(/^[ \t]+|[ \t]+$/,"",k); v=$0; sub(/^[^:]*:/,"",v); sub(/[ \t]*#.*/,"",v); gsub(/^[ \t]+|[ \t]+$/,"",v); print k "\t" v}' "$cfg" | while IFS=$'\t' read -r k v; do echo "    $k: $(safe "$v")"; done
    [ -z "$dbpath" ] && dbpath="$(awk -F: '/^[[:space:]]*dbPath:/ {v=$0; sub(/^[^:]*:/,"",v); gsub(/^[ \t]+|[ \t]+$/,"",v); print v; exit}' "$cfg")"
  fi
  [[ "$dbpath" =~ $SAFE_VAL ]] && [ -d "$dbpath" ] && echo "  data dir $dbpath: $(du -sm "$dbpath" 2>/dev/null | cut -f1) MiB on disk"
  echo "  listening: $(ss -ltnpH 2>/dev/null | grep "pid=$pid," | awk '{print $4}' | tr '\n' ' ')"
done
[ "$FOUND" = 1 ] || echo "no host mongod found"
echo "  (To see its real WiredTiger cache use you would need its credentials; this tool deliberately does not connect to it.)"

sec "4. SIZING (same method as mongo-sizing.sh; three honest views)"
for mode in conservative bounded measured; do
  echo "-- mode: $mode --"; MONGO_SIZING_MODE=$mode bash "$HERE/scripts/vps/mongo-sizing.sh" 2>&1 | sed 's/^/    /' | grep -vE '^    MONGO_(WT_CACHE_GB|MEM_LIMIT|SIZING_BUDGET_MB)='
done

sec "5. DOCKER"
if have docker; then
  run docker --version; run docker compose version
  runsh "docker info --format 'ServerVersion={{.ServerVersion}} Driver={{.Driver}} Root={{.DockerRootDir}} CgroupDriver={{.CgroupDriver}} CgroupVersion={{.CgroupVersion}} LiveRestore={{.LiveRestoreEnabled}} LogDriver={{.LoggingDriver}} Containers={{.Containers}} Running={{.ContainersRunning}} Images={{.Images}} Mirrors={{.RegistryConfig.Mirrors}} SecurityOptions={{.SecurityOptions}}'"
  echo "-- /etc/docker/daemon.json: APPROVED FIELDS ONLY (never the raw file) --"
  DJ="${PREFLIGHT_DAEMON_JSON:-/etc/docker/daemon.json}"
  if [ ! -e "$DJ" ]; then echo "    file not present"; elif [ ! -r "$DJ" ]; then echo "    file exists but is not readable (run with sudo)"
  else python3 - "$DJ" <<'PY'
import json, re, sys
from urllib.parse import urlsplit
SAFE = re.compile(r'^[A-Za-z0-9_./:,=-]{1,80}$')
def s(v):
    if isinstance(v, bool): return "true" if v else "false"
    return str(v) if isinstance(v, (int, float)) or (isinstance(v, str) and SAFE.match(v)) else "<not printed>"
def host(u):
    try:
        p = urlsplit(u); return (p.scheme + "://" + (p.hostname or "?") + (":" + str(p.port) if p.port else "")) if p.hostname else "<not printed>"
    except Exception:
        return "<not printed>"
try:
    d = json.load(open(sys.argv[1]))
    assert isinstance(d, dict)
except Exception:
    print("    file exists but is not valid JSON (contents not printed)"); sys.exit(0)
simple = ["live-restore", "log-driver", "storage-driver", "data-root", "iptables", "ip6tables", "userland-proxy", "ipv6", "icc", "max-concurrent-downloads", "max-concurrent-uploads", "default-cgroupns-mode", "shutdown-timeout", "bridge", "default-runtime", "experimental", "debug", "dns"]
shown = set()
for k in simple:
    if k in d:
        v = d[k]; shown.add(k)
        print("    %s: %s" % (k, ", ".join(s(x) for x in v) if isinstance(v, list) else s(v)))
if isinstance(d.get("log-opts"), dict):
    shown.add("log-opts")
    for k in ("max-size", "max-file", "mode"):
        if k in d["log-opts"]: print("    log-opts.%s: %s" % (k, s(d["log-opts"][k])))
if isinstance(d.get("exec-opts"), list):
    shown.add("exec-opts"); print("    exec-opts: %s" % ", ".join(s(x) for x in d["exec-opts"]))
for k in ("registry-mirrors", "insecure-registries"):
    if isinstance(d.get(k), list):
        shown.add(k); print("    %s (scheme://host only, never credentials/paths): %s" % (k, ", ".join(host(x) for x in d[k])))
rest = sorted(k for k in d if k not in shown)
print("    other keys present (NAMES ONLY, values never printed): %s" % (", ".join(s(k) for k in rest) if rest else "none"))
PY
  fi
  runsh "docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'"
  runsh "docker network ls --format 'table {{.Name}}\t{{.Driver}}\t{{.Scope}}'"
  runsh "docker volume ls --format 'table {{.Name}}\t{{.Driver}}'"
  runsh "docker images --format 'table {{.Repository}}\t{{.Tag}}\t{{.Size}}'"
  run docker system df
  echo "-- name conflicts with what docker-compose.mongo.yml would create --"
  for n in storefront-mongo; do docker ps -a --format '{{.Names}}' | grep -qx "$n" && echo "  CONFLICT: container $n exists" || echo "  ok: no container $n"; done
  for n in storefront_db; do docker network ls --format '{{.Name}}' | grep -qx "$n" && echo "  CONFLICT: network $n exists" || echo "  ok: no network $n"; done
  for n in storefront_mongo_data storefront_mongo_config; do docker volume ls --format '{{.Name}}' | grep -qx "$n" && echo "  CONFLICT: volume $n exists" || echo "  ok: no volume $n"; done
  if [ "$DO_COMPOSE" = 1 ]; then
    echo "-- compose file syntax (--compose-check; parse-only, dummy values, contacts nothing) --"
    if [ -f "$HERE/docker-compose.mongo.yml" ]; then
      echo "\$ docker compose -f docker-compose.mongo.yml config -q   (dummy env)"
      env MONGO_IMAGE=dummy:0 MONGO_WT_CACHE_GB=1 MONGO_MEM_LIMIT=2g MONGO_KEYFILE=/dev/null timeout 25 docker compose -f "$HERE/docker-compose.mongo.yml" config -q 2>&1 | sed 's/^/    /'; echo "    exit=${PIPESTATUS[0]}"
    else echo "    docker-compose.mongo.yml not found"; fi
  else echo "-- compose file syntax: skipped (default). Enable with --compose-check --"; fi
else echo "docker not found"; fi
runsh "systemctl is-active docker; systemctl is-enabled docker"
runsh "cat /sys/fs/cgroup/cgroup.controllers 2>/dev/null"

sec "6. DISK"
run df -hT / /var/lib/docker /opt; run df -i / ; run lsblk -o NAME,SIZE,TYPE,MOUNTPOINT,ROTA,FSTYPE
runsh "findmnt -no SOURCE,FSTYPE,OPTIONS /var/lib/docker 2>/dev/null || findmnt -no SOURCE,FSTYPE,OPTIONS /"
RUN_TIMEOUT=60 runsh "du -sm /var/lib/docker /opt/storefront/repo 2>/dev/null"

sec "7. NETWORK, FIREWALL, PORTS"
run ip -br addr; run ip route
echo "-- listening TCP sockets --"; ss -ltnpH 2>/dev/null | awk '{printf "    %-26s %s\n", $4, $6}'
echo "-- anything on 27017? --"; ss -ltnpH 'sport = :27017' 2>/dev/null | sed 's/^/    /'
runsh "ufw status verbose 2>&1 | head -25"
runsh "iptables -S INPUT 2>&1 | head -15; echo ...; iptables -S DOCKER-USER 2>&1 | head -8"
runsh "iptables -t nat -S DOCKER 2>&1 | head -12"
runsh "sysctl net.ipv4.ip_forward net.ipv4.conf.all.route_localnet 2>/dev/null"
PUB="${PREFLIGHT_PUBLIC_IP:-$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -1)}"   # PREFLIGHT_PUBLIC_IP is for the tests only
if [ "$DO_PROBE" = 1 ] && [ -n "$PUB" ]; then
  echo "-- TCP connect probes to this machine's own address $PUB, ports: ${PORTS[*]} (SSH 22 is not probed unless you listed it) --"
  for port in "${PORTS[@]}"; do if timeout 3 bash -c "</dev/tcp/$PUB/$port" 2>/dev/null; then echo "    $PUB:$port OPEN"; else echo "    $PUB:$port closed"; fi; done
else echo "-- TCP probes: skipped ($([ "$DO_PROBE" = 1 ] && echo "no public address found" || echo "--no-probe")) --"; fi
runsh "resolvectl status 2>/dev/null | grep -E 'DNS Servers|Current DNS' | head -4"

sec "8. IMAGE MIRROR  (metadata requests only$([ $DO_BLOB = 1 ] && echo " + a 20 MiB discarded layer download (--blob-test)"); nothing is pulled or stored)"
if [ "$DO_MIRROR" = 1 ] && have curl && have python3; then
  H="$MIRROR"; ACC="application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json"
  echo "-- GET $SCHEME://$H/v2/ --"; HDR="$(curl -sS -m 20 -D - -o /dev/null "$SCHEME://$H/v2/" 2>&1)"; echo "$HDR" | sed 's/^/    /' | tr -d '\r' | head -8
  WWW="$(echo "$HDR" | tr -d '\r' | grep -i '^www-authenticate:' | head -1)"
  REALM="$(printf '%s' "$WWW" | sed -n 's/.*realm="\([^"]*\)".*/\1/p')"; SERVICE="$(printf '%s' "$WWW" | sed -n 's/.*service="\([^"]*\)".*/\1/p')"
  PULLAUTH=""; if [ -n "$REALM" ]; then
    echo "-- anonymous pull authorization from $REALM (service=$SERVICE) --"
    PULLAUTH="$(curl -sS -m 20 "$REALM?service=$SERVICE&scope=repository:$REPO_PATH:pull" | python3 -c 'import sys,json
try: d=json.load(sys.stdin); print(d.get("token") or d.get("access_token") or "")
except Exception: print("")')"; echo "    anonymous pull authorization: $([ -n "$PULLAUTH" ] && echo "obtained (${#PULLAUTH} chars, value never printed)" || echo "NOT obtained")"; fi
  AUTHH=(); [ -n "$PULLAUTH" ] && AUTHH=(-H "Authorization: Bearer $PULLAUTH")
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
      if [ "$DO_BLOB" = 1 ]; then
        echo "-- download speed test (--blob-test): first 20 MiB of the largest layer, discarded --"
        curl -sS -m 90 -L "${AUTHH[@]}" -r 0-20971519 -o /dev/null -w "    http=%{http_code} downloaded=%{size_download}B time=%{time_total}s speed=%{speed_download}B/s\n" "$SCHEME://$H/v2/$REPO_PATH/blobs/$1" 2>&1 | tail -2
        echo "    estimated full pull ~ $(awk -v t="${4:-0}" 'BEGIN{printf "%d MiB of layers", t/1048576}') (time = size / speed above)"
      else echo "-- layer download speed test: skipped (default). Enable with --blob-test (downloads and discards 20 MiB) --"; fi
    else echo "    could not read the layer list"; fi
  else echo "    could not resolve the linux/amd64 manifest (see headers above). Fallback: build the image elsewhere and use docker save | scp."; fi
else echo "skipped (--no-mirror, or curl/python3 missing)"; fi

sec "9. SUMMARY LINES TO PASTE BACK (no secrets)"
echo "MemTotal_MiB=$(( $(awk '/^MemTotal:/{print $2}' /proc/meminfo) / 1024 )) MemAvailable_MiB=$(( $(awk '/^MemAvailable:/{print $2}' /proc/meminfo) / 1024 )) Swap_MiB=$(( $(awk '/^SwapTotal:/{print $2}' /proc/meminfo) / 1024 ))"
echo "report saved to: $OUT (mode $(stat -c %a "$OUT"))"
