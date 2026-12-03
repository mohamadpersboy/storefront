#!/usr/bin/env bash
# Fixture tests for mongo-sizing.sh using a fake /proc. Scenario 1 uses the real VPS numbers (9.7 GiB RAM).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
fail=0
mk() { # name memtotal_kB  [other: pid rss_kB cmdline cgroup]
  d="$T/$1"; mkdir -p "$d"; printf 'MemTotal: %s kB\nMemAvailable: %s kB\nSwapTotal: 4194300 kB\n' "$2" "$(( $2 / 2 ))" > "$d/meminfo"
  if [ -n "${3:-}" ]; then mkdir -p "$d/$3"; echo mongod > "$d/$3/comm"; printf 'VmRSS: %s kB\n' "$4" > "$d/$3/status"
    printf '%b' "$5" | tr ' ' '\0' > "$d/$3/cmdline"; echo "$6" > "$d/$3/cgroup"; fi
}
check() { # name expected_cache expected_limit [mode]
  got="$(PROC_ROOT="$T/$1" MONGO_SIZING_MODE="${4:-conservative}" bash "$HERE/mongo-sizing.sh" --env)"
  c="$(sed -n 's/^MONGO_WT_CACHE_GB=//p' <<<"$got")"; l="$(sed -n 's/^MONGO_MEM_LIMIT=//p' <<<"$got")"
  if [ "$c" = "$2" ] && [ "$l" = "$3" ]; then echo "PASS  $1: cache=$c limit=$l"; else echo "FAIL  $1: got cache=$c limit=$l expected cache=$2 limit=$3"; fail=1; fi
}
mk vps_default_other 10165248 4242 1843200 "mongod --dbpath /var/lib/mongodb --bind_ip 127.0.0.1" "0::/system.slice/mongod.service"
check vps_default_other 0.25 1280m          # real VPS: other mongod with NO cache setting counts at its default potential (4.35 GB + 0.5)
mk vps_measured 10165248 4242 1843200 "mongod --dbpath /var/lib/mongodb" "0::/system.slice/mongod.service"
check vps_measured 1.75 2816m measured       # 9927-3072-1800=5055 MiB left -> 0.5*(5055-1024)/1024=1.97 -> 1.75 GB
mk vps_capped 10165248 4242 1843200 "mongod --wiredTigerCacheSizeGB 1.5" "0::/system.slice/mongod.service"
check vps_capped 1.75 2816m                  # other mongod capped at 1.5 GB -> potential 2048 MiB -> 4807 left -> 1.85 -> 1.75 GB
mkdir -p "$T/db_small" "$T/db_big"; head -c 100000000 /dev/zero > "$T/db_small/f"; head -c 3000000000 /dev/zero > "$T/db_big/f" 2>/dev/null || head -c 1500000000 /dev/zero > "$T/db_big/f"
mk vps_bounded_small 10165248 4242 307200 "mongod --dbpath $T/db_small" "0::/system.slice/mongod.service"
check vps_bounded_small 2.25 3328m bounded    # 100 MB of data: counted max(300 RSS, min(4966, 4*95+512=892)) -> 5943 left -> 2.40 -> 2.25 GB
mk vps_bounded_big 10165248 4242 307200 "mongod --dbpath $T/db_big" "0::/system.slice/mongod.service"
check vps_bounded_big 0.25 1280m bounded      # >=1.4 GB of data: bound exceeds the potential (4966) or is large -> stays conservative
mk alone 10165248
check alone 2.75 3840m                       # nothing else on the box
mk container_ignored 10165248 4242 900000 "mongod --replSet rs0" "0::/docker/abcdef"
check container_ignored 2.75 3840m           # a containerized mongod is ignored
mk tiny 2097152
check tiny 0.25 1280m                        # 2 GiB box -> floor
exit $fail
