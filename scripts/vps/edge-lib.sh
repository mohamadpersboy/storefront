#!/usr/bin/env bash
# Shared helpers for edge.sh, cert-issue.sh and cert-renew.sh. Functions only; sourcing it changes nothing.

# edge_kv <file> <KEY>: value of the last KEY=value line. Never evaluates the file as shell.
edge_kv() {
  local v
  v="$(grep -E "^$2=" "$1" 2>/dev/null | tail -n 1 | cut -d= -f2-)" || true
  v="${v%$'\r'}"; v="${v#\"}"; v="${v%\"}"; v="${v#\'}"; v="${v%\'}"
  printf '%s' "$v"
}

# edge_load_env <file>: export the known keys that the file defines. Rejects unexpected characters.
edge_load_env() {
  local f="$1" k v
  [ -f "$f" ] || { echo "ERROR: missing $f (run: edge.sh setup)" >&2; return 1; }
  for k in DOMAIN EXTRA_NAMES CERTBOT_EMAIL HSTS_MAX_AGE EDGE_MODE NGINX_IMAGE CERTBOT_IMAGE; do
    grep -qE "^$k=" "$f" || continue
    v="$(edge_kv "$f" "$k")"
    [[ "$v" =~ ^[A-Za-z0-9@._:/+\ -]*$ ]] || { echo "ERROR: unexpected characters in $k in $f" >&2; return 1; }
    export "$k=$v"
  done
}

# edge_load_image_tag <base-dir>: export IMAGE_TAG from <base-dir>/state/current (written by deploy.sh).
# docker-compose.prod.yml requires IMAGE_TAG for every compose command, even for nginx/certbot only.
edge_load_image_tag() {
  local f="$1/state/current" t
  if [ ! -f "$f" ]; then
    echo "ERROR: $f not found. The app image tag is unknown: run scripts/vps/update.sh first (it writes this file)." >&2; return 1
  fi
  t="$(head -n 1 "$f" | tr -d '[:space:]')"
  [ -n "$t" ] || { echo "ERROR: $f is empty." >&2; return 1; }
  [[ "$t" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || { echo "ERROR: $f does not contain a valid image tag." >&2; return 1; }
  export IMAGE_TAG="$t"
}
