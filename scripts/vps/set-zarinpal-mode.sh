#!/usr/bin/env bash
# Switch the main site between test payments and REAL payments, then restart the app.
#   sudo bash /opt/storefront/repo/scripts/vps/set-zarinpal-mode.sh production   # real money
#   sudo bash /opt/storefront/repo/scripts/vps/set-zarinpal-mode.sh sandbox      # test payments
# Prints only the mode, never the merchant id. Use production only after the owner approves.
set -euo pipefail
MODE="${1:-}"
case "$MODE" in sandbox|production) ;; *) echo "usage: $0 sandbox|production" >&2; exit 2;; esac
FILE="${ENV_FILE:-/opt/storefront/.env.production}"
REPO="${REPO:-/opt/storefront/repo}"
STATE="${STATE_FILE:-/opt/storefront/state/current}"
[ -f "$FILE" ] && [ -s "$STATE" ] || { echo "missing $FILE or $STATE" >&2; exit 1; }

if [ "$MODE" = production ]; then
  read -rp "REAL payments: customers' cards will be charged. Type REAL to continue: " ANSWER
  [ "$ANSWER" = REAL ] || { echo "cancelled; nothing changed" >&2; exit 1; }
fi

TMP="$(mktemp "$FILE.tmp.XXXXXX")"; trap 'rm -f "$TMP"' EXIT
sed '/^ZARINPAL_MODE=/d' "$FILE" > "$TMP"
[ -z "$(tail -c1 "$TMP")" ] || echo >> "$TMP"
printf 'ZARINPAL_MODE=%s\n' "$MODE" >> "$TMP"
chown --reference="$FILE" "$TMP"; chmod --reference="$FILE" "$TMP"
mv "$TMP" "$FILE"

cd "$REPO"
IMAGE_TAG="$(cat "$STATE")" docker compose -p storefront -f docker-compose.prod.yml up -d --force-recreate app </dev/null
for _ in $(seq 60); do
  if [ "$(docker inspect -f '{{.State.Health.Status}}' storefront-app 2>/dev/null)" = healthy ]; then
    echo "app: healthy"
    echo "payment mode in the running app: $(docker exec storefront-app printenv ZARINPAL_MODE)"
    bash "$REPO/scripts/vps/warmup.sh" || echo "WARNING: warm-up failed" >&2
    exit 0
  fi
  sleep 2
done
echo "app is not healthy; check: docker logs --tail 50 storefront-app" >&2
exit 1
