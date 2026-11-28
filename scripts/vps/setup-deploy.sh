#!/usr/bin/env bash
# One-time (re-runnable) setup on the VPS. Run as root from the repo checkout:
#   sudo bash scripts/vps/setup-deploy.sh 'ssh-ed25519 AAAA... storefront-ci'
# The `deploy` user has no password, no sudo (except one script), and no docker group.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 1; }
PUB="${1:?usage: setup-deploy.sh '<ssh-ed25519 public key line>'}"
[[ "$PUB" == ssh-ed25519\ * ]] || { echo "need an ssh-ed25519 public key" >&2; exit 2; }
[[ "$PUB" != *$'\n'* && "$PUB" != *'"'* ]] || { echo "bad key text" >&2; exit 2; }

SRC="$(cd "$(dirname "$0")" && pwd)"
id deploy >/dev/null 2>&1 || adduser --system --group --shell /bin/bash --home /home/deploy deploy

install -d -m 755 -o root -g root /opt/storefront /opt/storefront/bin
install -d -m 700 -o root -g root /opt/storefront/incoming /opt/storefront/state
install -m 755 -o root -g root "$SRC/receive-image.sh" /opt/storefront/bin/receive-image.sh
install -m 755 -o root -g root "$SRC/ssh-entry.sh" /opt/storefront/bin/ssh-entry.sh

echo 'deploy ALL=(root) NOPASSWD: /opt/storefront/bin/receive-image.sh' > /etc/sudoers.d/storefront-deploy
chmod 440 /etc/sudoers.d/storefront-deploy
visudo -cf /etc/sudoers.d/storefront-deploy

install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
printf 'restrict,command="/opt/storefront/bin/ssh-entry.sh" %s\n' "$PUB" > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys
echo "setup OK. Host key fingerprint (for GitHub secret VPS_KNOWN_HOSTS):"
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
