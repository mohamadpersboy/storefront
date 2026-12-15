#!/usr/bin/env bash
# Deploy one image (full commit SHA) from GHCR with health check and auto rollback.
# Run as root on the VPS. Usage: deploy.sh <sha>   (or: scripts/vps/update.sh)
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

IMAGE_REPO="ghcr.io/mohamadpersboy/storefront"
IMAGE="$IMAGE_REPO:$SHA"

# CI may still be building this commit: retry the pull for a while.
pull_image() {
  local i
  for ((i = 1; i <= ${PULL_RETRIES:-20}; i++)); do
    docker pull -q "$IMAGE" >/dev/null && return 0
    echo "image not available yet (try $i); waiting 15s" >&2
    sleep 15
  done
  return 1
}
docker image inspect "$IMAGE" >/dev/null 2>&1 || pull_image || { echo "cannot pull $IMAGE" >&2; exit 4; }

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

  # Keep the 3 newest images, plus the current and previous deploy images.
  # The previous image is a rollback anchor and must never be pruned here.
  mapfile -t IMAGE_TAGS < <(
    docker image ls "$IMAGE_REPO" --format '{{.CreatedAt}}|{{.Tag}}' |
      sort -r | cut -d'|' -f2
  )
  for i in "${!IMAGE_TAGS[@]}"; do
    tag="${IMAGE_TAGS[$i]}"
    [ -n "$tag" ] || continue
    [ "$tag" = "$SHA" ] && continue
    [ -n "$PREV" ] && [ "$tag" = "$PREV" ] && continue
    if (( i >= 3 )); then
      docker rmi "$IMAGE_REPO:$tag" >/dev/null 2>&1 || true
    fi
  done

  echo "deploy: OK"
  exit 0
fi

echo "deploy: health check FAILED" >&2
docker logs --tail 30 storefront-app >&2 || true
if [ -n "$PREV" ] && docker image inspect "$IMAGE_REPO:$PREV" >/dev/null 2>&1; then
  echo "rollback to $PREV" >&2
  up "$PREV"
  wait_healthy && echo "rollback: OK" >&2 || echo "rollback: ALSO UNHEALTHY" >&2
fi
exit 1
