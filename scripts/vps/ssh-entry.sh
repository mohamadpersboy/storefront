#!/usr/bin/env bash
# SSH forced command for the `deploy` user. Allows exactly: receive <40-hex-sha>
set -euo pipefail
cmd="${SSH_ORIGINAL_COMMAND:-}"
if [[ "$cmd" =~ ^receive\ ([0-9a-f]{40})$ ]]; then
  exec sudo -n /opt/storefront/bin/receive-image.sh "${BASH_REMATCH[1]}"
fi
echo "forbidden" >&2
exit 1
