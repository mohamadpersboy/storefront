#!/usr/bin/env bash
# Deploy one image tag (full commit SHA) with health check and auto rollback.
# Run as root on the VPS (called by receive-image.sh). Usage: deploy.sh <sha>
set -euo pipefail

SHA="${1:?usage: deploy.sh <40-hex-sha>}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "bad sha" >&2; exit 2; }

BASE=/opt/storefront
STATE="$BASE/state"
COMPOSE="$(cd "$(dirname "$0")/.." && pwd)/docker-compose.prod.yml"
TIMEOUT="${HEALTH_TIMEOUT:-90}"
mkdir -p "$STATE"

exec 9>"$STATE/deploy.lock"
flock -n 9 || { echo "another deploy is running" >&2; exit 3; }

docker image inspect "storefront:$SHA" >/dev/null

up() { IMAGE_TAG="$1" docker compose -p storefront -f "$COMPOSE" up -d app; }

wait_healthy() {
  local i status
  for ((i = 0; i < TIMEOUT; i += 3)); do
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' storefront-app 2>/dev/null || echo missing)"
    [ "$status" = healthy ] && return 0
    sleep 3
  done
  return 1
}

PREV=""
[ -f "$STATE/current" ] && PREV="$(cat "$STATE/current")"

echo "deploy: $SHA (previous: ${PREV:-none})"
up "$SHA"
if wait_healthy; then
  [ -n "$PREV" ] && [ "$PREV" != "$SHA" ] && echo "$PREV" > "$STATE/previous"
  echo "$SHA" > "$STATE/current"
  # keep the 3 newest images, remove older ones
  docker image ls storefront --format '{{.CreatedAt}}|{{.Tag}}' | sort -r | tail -n +4 | cut -d'|' -f2 \
    | while read -r t; do docker rmi "storefront:$t" >/dev/null 2>&1 || true; done
  echo "deploy: OK"
  exit 0
fi

echo "deploy: health check FAILED" >&2
docker logs --tail 30 storefront-app >&2 || true
if [ -n "$PREV" ] && docker image inspect "storefront:$PREV" >/dev/null 2>&1; then
  echo "rollback to $PREV" >&2
  up "$PREV"
  wait_healthy && echo "rollback: OK" >&2 || echo "rollback: ALSO UNHEALTHY" >&2
fi
exit 1
