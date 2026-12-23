#!/usr/bin/env bash
# Ask for the Neshan "services" key, test it, save it in the production env file and restart the app.
#   sudo bash /opt/storefront/repo/scripts/vps/set-neshan-service-key.sh
# The key is typed hidden. It is never printed, never in argv and never in the shell history.
set -euo pipefail
FILE="${ENV_FILE:-/opt/storefront/.env.production}"
REPO="${REPO:-/opt/storefront/repo}"
STATE="${STATE_FILE:-/opt/storefront/state/current}"
[ -f "$FILE" ] && [ -s "$STATE" ] || { echo "missing $FILE or $STATE" >&2; exit 1; }

read -rsp "Neshan service key (hidden): " KEY; echo
KEY="${KEY//[[:space:]]/}"
[[ "$KEY" =~ ^[A-Za-z0-9._-]{10,200}$ ]] || { echo "this does not look like a Neshan key; nothing changed" >&2; exit 1; }
case "$KEY" in web.*) echo "this is a web map key; create one in the services tab. Nothing changed" >&2; exit 1;; esac

# curl reads the header from stdin, so the key is not visible in the process list
CODE="$(printf 'header = "Api-Key: %s"\n' "$KEY" | curl -sS -m 15 -o /dev/null -w '%{http_code}' -K - \
  'https://api.neshan.org/v5/reverse?lat=36.6736&lng=48.4787')" || CODE=000
[ "$CODE" = 200 ] || { echo "Neshan refused the test request (HTTP $CODE); nothing changed" >&2; exit 1; }
echo "Neshan accepted the key"

TMP="$(mktemp "$FILE.tmp.XXXXXX")"; trap 'rm -f "$TMP"' EXIT
sed '/^NESHAN_SERVICE_API_KEY=/d' "$FILE" > "$TMP"
[ -z "$(tail -c1 "$TMP")" ] || echo >> "$TMP"
printf 'NESHAN_SERVICE_API_KEY=%s\n' "$KEY" >> "$TMP"
chown --reference="$FILE" "$TMP"; chmod --reference="$FILE" "$TMP"
mv "$TMP" "$FILE"
echo "saved (value hidden)"

cd "$REPO"
IMAGE_TAG="$(cat "$STATE")" docker compose -p storefront -f docker-compose.prod.yml up -d --force-recreate app </dev/null
for _ in $(seq 60); do
  if [ "$(docker inspect -f '{{.State.Health.Status}}' storefront-app 2>/dev/null)" = healthy ]; then
    echo "app: healthy"
    bash "$REPO/scripts/vps/warmup.sh" || echo "WARNING: warm-up failed" >&2
    exit 0
  fi
  sleep 2
done
echo "app is not healthy; check: docker logs --tail 50 storefront-app" >&2
exit 1
