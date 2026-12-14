#!/usr/bin/env bash
# Phase 9.5 — READ-ONLY reconciliation snapshot of the VPS. Changes nothing.
# Prints: repo state, containers, networks, volumes, ports, timers, GPG key facts, backup dir facts,
# secret-file permissions and VARIABLE NAMES ONLY. Never prints secret values, never reads Config.Env.
# Run: sudo bash /opt/storefront/repo/scripts/vps/reconcile-readonly.sh 2>&1 | tee /tmp/reconcile.txt
set -u
BASE="${STOREFRONT_BASE:-/opt/storefront}"
REPO="$BASE/repo"
sec() { printf '\n=== %s ===\n' "$1"; }
sec "time/host"; date -u +%FT%TZ; hostname
sec "repo (git, read-only)"
git -C "$REPO" rev-parse HEAD 2>&1; git -C "$REPO" rev-parse --abbrev-ref HEAD 2>&1
git -C "$REPO" status --porcelain 2>&1 | head -30
git -C "$REPO" log -1 --format='%H %ci' 2>&1
sec "backup-tools dir (names, sizes, hashes)"
for d in "$BASE/backup-tools" "$REPO/scripts/backup"; do
  [ -d "$d" ] && { echo "dir: $d"; ls -la "$d"; (cd "$d" && sha256sum *.sh 2>/dev/null); }
done
sec "docker containers (name image status restart)"
docker ps -a --format '{{.Names}}|{{.Image}}|{{.Status}}' 2>&1
for c in $(docker ps -a --format '{{.Names}}' 2>/dev/null); do
  docker inspect -f '{{.Name}} restart={{.HostConfig.RestartPolicy.Name}} readonly={{.HostConfig.ReadonlyRootfs}} mem={{.HostConfig.Memory}} cpus={{.HostConfig.NanoCpus}} pids={{.HostConfig.PidsLimit}} capdrop={{.HostConfig.CapDrop}} secopt={{.HostConfig.SecurityOpt}} nets={{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$c" 2>&1
done
sec "published ports"; docker ps --format '{{.Names}}: {{.Ports}}' 2>&1
sec "listening 27017 / 80 / 443 / 3000"; ss -ltnH 2>/dev/null | awk '{print $4}' | grep -E ':(27017|80|443|3000|3100)$' | sort -u
sec "networks / volumes"; docker network ls --format '{{.Name}} {{.Driver}}' 2>&1; docker volume ls --format '{{.Name}}' 2>&1
sec "systemd timers (storefront-*)"; systemctl list-timers 'storefront-*' --all --no-pager 2>&1 | head -20
sec "cron/timer for backup (names only)"
systemctl list-unit-files --no-pager 2>/dev/null | grep -iE 'backup|rclone' ; for f in /etc/cron.d/*; do case "$f" in *backup*|*storefront*) echo "$f";; esac; done 2>/dev/null
sec "ufw"; ufw status 2>&1 | head -15
sec "GPG public keys (fingerprint + expiry only)"
gpg --batch --list-keys --with-colons --fixed-list-mode 2>&1 | awk -F: '/^pub/{print "pub created="$6" expires="$7" validity="$2} /^fpr/{print "fpr "$10}'
sec "GPG SECRET key count (must be 0 on VPS)"
gpg --batch --list-secret-keys --with-colons 2>/dev/null | grep -c '^sec' || true
for h in /root/.gnupg /home/*/.gnupg; do [ -d "$h" ] && echo "gnupg home: $h secret-keys=$(GNUPGHOME=$h gpg --batch --list-secret-keys --with-colons 2>/dev/null | grep -c '^sec')"; done
sec "secret files (perm owner size, NO content)"
for f in "$BASE/.env.production" "$BASE"/secrets/* /opt/storefront-staging/secrets/*; do [ -e "$f" ] && stat -c '%a %U:%G %s %n' "$f"; done 2>/dev/null
sec ".env.production VARIABLE NAMES ONLY"
[ -r "$BASE/.env.production" ] && sed -E 's/^[[:space:]]*#.*//; s/=.*//; /^[[:space:]]*$/d' "$BASE/.env.production" | sort
sec "backups on disk (names/sizes only)"
[ -d "$BASE/backups" ] && { find "$BASE/backups" -maxdepth 6 -type f -printf '%p %s\n' 2>/dev/null | head -40; du -sh "$BASE/backups" 2>/dev/null; }
sec "certificate dates (no keys)"
for c in "$BASE"/letsencrypt/live/*/fullchain.pem; do [ -f "$c" ] && { echo "$c"; openssl x509 -noout -enddate -issuer -in "$c"; }; done 2>/dev/null
sec "disk / memory"; df -h / | tail -1; free -m | sed -n 1,3p
sec "rclone (version + remote NAMES only)"; command -v rclone && rclone version 2>&1 | head -1 && rclone listremotes 2>&1
echo; echo "END (read-only; nothing was changed)"
