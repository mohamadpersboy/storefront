#!/usr/bin/env bash
# Regression tests for mongo-setup.sh (needs root, uses a temp dir, touches nothing else).
set -uo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"; D="$(mktemp -d)"; trap 'rm -rf "$D"' EXIT
fail=0; ok() { echo "PASS  $1"; }; bad() { echo "FAIL  $1"; fail=1; }
S() { bash "$HERE/mongo-setup.sh" --dir "$D" "$@" 2>&1; }
img() { sed -n 's/^MONGO_IMAGE=//p' "$D/mongo.compose.env"; }

OUT1="$(S --registry docker.arvancloud.ir/library/)"
[ "$(stat -c '%a' "$D/secrets")" = 700 ] && ok "secrets dir is 700" || bad "secrets dir mode"
[ "$(stat -c '%a %u:%g' "$D/secrets/mongo-keyfile")" = "400 999:999" ] && ok "keyfile is 400 owned by 999:999" || bad "keyfile mode/owner"
[ "$(stat -c '%a %U' "$D/secrets/mongo.secrets.env")" = "600 root" ] && ok "secrets env is 600 root" || bad "secrets env mode"
[ "$(img)" = "docker.arvancloud.ir/library/mongo:8.0.4" ] && ok "image uses the mirror prefix and the pinned version" || bad "image: $(img)"
for k in MONGO_ROOT_PASSWORD MONGO_APP_PASSWORD MONGO_BACKUP_PASSWORD; do
  pw="$(sed -n "s/^$k=//p" "$D/secrets/mongo.secrets.env")"
  [ "${#pw}" = 32 ] && ! grep -qF "$pw" <<<"$OUT1" && ok "$k: 32 chars and never printed" || bad "$k length/leak"
done
grep -qiE 'password' "$D/mongo.compose.env" && bad "compose env must not hold passwords" || ok "compose env holds no password"
A="$(sha256sum "$D/secrets/mongo.secrets.env" "$D/secrets/mongo-keyfile" | cut -d' ' -f1 | tr -d '\n')"; S >/dev/null
B="$(sha256sum "$D/secrets/mongo.secrets.env" "$D/secrets/mongo-keyfile" | cut -d' ' -f1 | tr -d '\n')"
[ "$A" = "$B" ] && ok "second run keeps secrets and keyfile unchanged (idempotent)" || bad "secrets changed on re-run"
sed -i 's|^MONGO_IMAGE=.*|MONGO_IMAGE=docker.arvancloud.ir/library/mongo@sha256:0123456789abcdef|' "$D/mongo.compose.env"
S --resize >/dev/null; [ "$(img)" = "docker.arvancloud.ir/library/mongo@sha256:0123456789abcdef" ] && ok "--resize keeps the digest pin and the mirror" || bad "--resize reset the image to $(img)"
S --resize --version 8.0.5 --registry docker.arvancloud.ir/library/ >/dev/null; [ "$(img)" = "docker.arvancloud.ir/library/mongo:8.0.5" ] && ok "explicit --version/--registry still override" || bad "explicit flags ignored"
grep -q '^MONGO_WT_CACHE_GB=[0-9.]*$' "$D/mongo.compose.env" && grep -q '^MONGO_MEM_LIMIT=[0-9]*m$' "$D/mongo.compose.env" && ok "cache and memory limit are written" || bad "sizing values missing"
exit $fail
