#!/usr/bin/env bash
# Install and enable the monitor timer and (optionally) the certificate renewal timer.
#   sudo bash scripts/vps/install-edge-timers.sh monitor        # safe before nginx exists
#   sudo bash scripts/vps/install-edge-timers.sh cert-renew     # only after the first certificate exists
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 1; }
REPO="$(cd "$(dirname "$0")/../.." && pwd)"; U=/etc/systemd/system
what="${1:?monitor|cert-renew}"
case "$what" in monitor | cert-renew) ;; *) echo "monitor|cert-renew" >&2; exit 2 ;; esac
install -m 0644 "$REPO/deploy/systemd/storefront-$what.service" "$REPO/deploy/systemd/storefront-$what.timer" "$U/"
mkdir -p /opt/storefront/state/monitor
systemctl daemon-reload
systemctl enable --now "storefront-$what.timer"
systemctl list-timers "storefront-$what.timer" --no-pager
