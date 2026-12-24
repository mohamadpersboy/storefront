#!/usr/bin/env bash
# Light GET-only load check of the running site (5, 10, 20 parallel users). Creates no data.
# Stops by itself when pages get slow or fail. Usage: sudo bash load-check.sh [seconds per stage]
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="${APP_CONTAINER:-storefront-app}"
stats() { docker stats --no-stream --format '  {{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}' 2>/dev/null; }
restarts() { docker inspect -f '{{.RestartCount}} oom={{.State.OOMKilled}} health={{.State.Health.Status}}' "$APP"; }
echo "before: restarts=$(restarts)"; stats
docker exec -i "$APP" node --input-type=module - "${1:-15}" < "$HERE/load-check.mjs"
rc=$?
echo "after: restarts=$(restarts)"; stats
exit "$rc"
