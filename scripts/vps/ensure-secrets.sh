#!/usr/bin/env bash
# Add CRON_SECRET and WARMUP_SECRET to the production env file if they are missing.
# Values come from /dev/urandom and are NEVER printed. Existing values are never changed.
#   sudo bash scripts/vps/ensure-secrets.sh [/opt/storefront/.env.production]
# After a change the container must be re-created so it sees the new env:
#   cd /opt/storefront/repo && sudo IMAGE_TAG=$(cat /opt/storefront/state/current) \
#     docker compose -p storefront -f docker-compose.prod.yml up -d --force-recreate app
set -euo pipefail
FILE="${1:-/opt/storefront/.env.production}"
[ -f "$FILE" ] || { echo "missing $FILE" >&2; exit 1; }
chmod 600 "$FILE"
changed=0
for name in CRON_SECRET WARMUP_SECRET; do
  if grep -Eq "^${name}=.+" "$FILE"; then
    echo "$name: already set"
  else
    # remove an empty placeholder line, then append a fresh 64-hex value
    sed -i "/^${name}=\$/d" "$FILE"
    printf '%s=%s\n' "$name" "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" >> "$FILE"
    echo "$name: generated (value hidden)"
    changed=1
  fi
done
[ "$changed" = 1 ] && echo "Re-create the container to load the new values (see the comment at the top of this script)."
exit 0
