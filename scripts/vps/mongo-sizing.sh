#!/usr/bin/env bash
# Phase 6 — derives MONGO_WT_CACHE_GB and MONGO_MEM_LIMIT from the REAL machine. Every input is printed; nothing is guessed silently.
#   bash scripts/vps/mongo-sizing.sh            human report on stderr + KEY=VALUE lines on stdout
#   bash scripts/vps/mongo-sizing.sh --env      only KEY=VALUE lines
# Method (MongoDB guidance: WiredTiger cache ~ 50% of (RAM - 1 GiB)), applied to the RAM that is really left for this mongod:
#   budget = MemTotal - OS/Docker reserve - app reserve - edge reserve - OTHER mongod processes already on the host
#   cache  = floor_to_0.25GB( 0.5 * (budget - 1 GiB) ), clamped to [0.25, 8]      mem_limit = cache + 1 GiB (connections, sorts, oplog)
# "conservative" (default) counts another host mongod at its POTENTIAL size (its configured/default cache + 0.5 GiB),
# because its cache grows when data grows; MONGO_SIZING_MODE=measured counts only its current RSS;
# MONGO_SIZING_MODE=bounded counts max(RSS, min(potential, 4 x its on-disk data + 0.5 GiB)): a WiredTiger cache cannot hold
# more than the data it serves (compressed data expands ~2-4x in memory), so a small database cannot fill a 4 GB cache.
# Overrides: RESERVE_OS_MB(1024) RESERVE_APP_MB(1536) RESERVE_EDGE_MB(512) FORCE_CACHE_GB (CI/tests only)
set -euo pipefail
PROC="${PROC_ROOT:-/proc}"   # PROC_ROOT only for the fixture tests
ENV_ONLY=0; [ "${1:-}" = "--env" ] && ENV_ONLY=1
say() { [ "$ENV_ONLY" = 1 ] || echo "$@" >&2; }
OS_MB="${RESERVE_OS_MB:-1024}"; APP_MB="${RESERVE_APP_MB:-1536}"; EDGE_MB="${RESERVE_EDGE_MB:-512}"
MODE="${MONGO_SIZING_MODE:-conservative}"
kb() { awk -v k="$1" '$1==k":"{print $2}' "$PROC/meminfo"; }
TOTAL_MB=$(( $(kb MemTotal) / 1024 )); AVAIL_MB=$(( $(kb MemAvailable) / 1024 )); SWAP_MB=$(( $(kb SwapTotal) / 1024 ))
say "== inputs (measured on this machine) =="
say "MemTotal ${TOTAL_MB} MiB | MemAvailable now ${AVAIL_MB} MiB | Swap ${SWAP_MB} MiB | CPUs $(nproc)"

OTHER_MB=0
for d in "$PROC"/[0-9]*; do
  pid="${d#"$PROC"/}"; [ "$(cat "$d/comm" 2>/dev/null || true)" = "mongod" ] || continue
  if grep -qE 'docker|containerd|kubepods' "$d/cgroup" 2>/dev/null; then say "mongod pid $pid is containerized (ignored: it is ours or already accounted for)"; continue; fi
  rss_mb=$(( $(awk '/^VmRSS:/{print $2}' "$d/status" 2>/dev/null || echo 0) / 1024 ))
  args="$(tr '\0' ' ' < "$d/cmdline" 2>/dev/null || true)"
  cache_gb="$(printf '%s' "$args" | sed -n 's/.*--wiredTigerCacheSizeGB[= ]\([0-9.]*\).*/\1/p')"
  if [ -z "$cache_gb" ]; then
    cfg="$(printf '%s' "$args" | sed -n 's/.*\(--config\|-f\)[= ]\([^ ]*\).*/\2/p')"
    [ -n "$cfg" ] && [ -r "$cfg" ] && cache_gb="$(sed -n 's/^[[:space:]]*cacheSizeGB:[[:space:]]*\([0-9.]*\).*/\1/p' "$cfg" | head -1)"
  fi
  src="configured"
  if [ -z "$cache_gb" ]; then cache_gb="$(awk -v t="$TOTAL_MB" 'BEGIN{c=0.5*(t/1024-1); if(c<0.25)c=0.25; printf "%.2f", c}')"; src="DEFAULT (50% of RAM-1GiB; nothing configured)"; fi
  potential_mb=$(awk -v c="$cache_gb" 'BEGIN{printf "%d", c*1024+512}')
  dbpath="$(printf '%s' "$args" | sed -n 's/.*--dbpath[= ]\([^ ]*\).*/\1/p')"
  if [ -z "$dbpath" ]; then cfg2="$(printf '%s' "$args" | sed -n 's/.*\(--config\|-f\)[= ]\([^ ]*\).*/\2/p')"; [ -n "$cfg2" ] && [ -r "$cfg2" ] && dbpath="$(sed -n 's/^[[:space:]]*dbPath:[[:space:]]*\([^ #]*\).*/\1/p' "$cfg2" | head -1)"; fi
  data_mb=""; [ -n "$dbpath" ] && [ -d "$dbpath" ] && data_mb="$(du -sm "$dbpath" 2>/dev/null | cut -f1)"
  use_mb=$potential_mb
  if [ "$MODE" = "measured" ]; then use_mb=$rss_mb
  elif [ "$MODE" = "bounded" ]; then
    if [ -n "$data_mb" ]; then use_mb=$(awk -v p="$potential_mb" -v d="$data_mb" -v r="$rss_mb" 'BEGIN{b=4*d+512; if(b>p)b=p; if(b<r)b=r; printf "%d", b}')
    else say "  (data size of the host mongod unreadable: run as root; falling back to potential)"; fi
  fi
  say "host mongod pid $pid: RSS ${rss_mb} MiB, data ${data_mb:-unknown} MiB, WT cache ${cache_gb} GB ($src) -> potential ${potential_mb} MiB, counted ${use_mb} MiB [${MODE}]"
  OTHER_MB=$(( OTHER_MB + use_mb ))
done
[ "$OTHER_MB" -gt 0 ] || say "no other host mongod found"

BUDGET_MB=$(( TOTAL_MB - OS_MB - APP_MB - EDGE_MB - OTHER_MB ))
say "reserves: OS+Docker ${OS_MB} + app ${APP_MB} + edge ${EDGE_MB} + other mongod ${OTHER_MB} MiB  =>  left for this mongod: ${BUDGET_MB} MiB"
if [ -n "${FORCE_CACHE_GB:-}" ]; then CACHE="$FORCE_CACHE_GB"; say "FORCE_CACHE_GB=${CACHE} (override for tests)"
else CACHE="$(awk -v b="$BUDGET_MB" 'BEGIN{c=0.5*(b-1024)/1024; c=int(c*4)/4; if(c<0.25)c=0.25; if(c>8)c=8; printf "%.2f", c}')"; fi
LIMIT_MB="$(awk -v c="$CACHE" 'BEGIN{m=c*1024+1024; m=int((m+127)/128)*128; printf "%d", m}')"
say "== result =="
say "MONGO_WT_CACHE_GB=${CACHE}   MONGO_MEM_LIMIT=${LIMIT_MB}m"
if [ "$BUDGET_MB" -lt 2048 ]; then say "WARNING: only ${BUDGET_MB} MiB are left for MongoDB. The cache is at/near the 0.25 GB floor. Decide: cap the other host mongod, free memory, or add RAM; do not just raise the number."; fi
if [ "$LIMIT_MB" -gt "$BUDGET_MB" ] && [ "$BUDGET_MB" -gt 0 ]; then say "WARNING: container limit (${LIMIT_MB} MiB) is larger than the computed budget (${BUDGET_MB} MiB); under memory pressure the host may swap."; fi
echo "MONGO_WT_CACHE_GB=${CACHE}"; echo "MONGO_MEM_LIMIT=${LIMIT_MB}m"; echo "MONGO_SIZING_BUDGET_MB=${BUDGET_MB}"
