#!/usr/bin/env bash
# Read-only probe: does the ParsPack FTP host accept explicit FTPS with a valid certificate?
# Reads FTP_* from the env file. Never prints the password. Writes nothing unless --write-test.
# Usage: sudo bash scripts/vps/ftp-probe.sh [--env-file /opt/storefront/.env.production] [--write-test]
set -uo pipefail

ENV_FILE=/opt/storefront/.env.production
WRITE_TEST=0
while [ $# -gt 0 ]; do
  case "$1" in
    --env-file) ENV_FILE="${2:?}"; shift 2 ;;
    --write-test) WRITE_TEST=1; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

[ -r "$ENV_FILE" ] || { echo "cannot read $ENV_FILE" >&2; exit 2; }
command -v curl >/dev/null || { echo "curl is required" >&2; exit 2; }

get() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | sed -e "s/^['\"]//" -e "s/['\"]\$//"; }
HOST="$(get FTP_HOST)"; PORT="$(get FTP_PORT)"; USER_="$(get FTP_USER)"; PASS="$(get FTP_PASSWORD)"; ROOT="$(get FTP_ROOT_DIR)"
PORT="${PORT:-21}"
for v in HOST USER_ PASS ROOT; do [ -n "${!v}" ] || { echo "FTP_${v%_} is missing in env file" >&2; exit 2; }; done

NETRC="$(mktemp)"; chmod 600 "$NETRC"
trap 'rm -f "$NETRC"' EXIT
printf 'machine %s login %s password %s\n' "$HOST" "$USER_" "$PASS" > "$NETRC"
BASE="ftp://${HOST}:${PORT}"
COMMON=(--netrc-file "$NETRC" --connect-timeout 10 --max-time 30 -sS)
ROOT_PATH="/${ROOT#/}"; ROOT_PATH="${ROOT_PATH%/}"

result() { printf '%-34s %s\n' "$1" "$2"; }

echo "FTP host: $HOST:$PORT  user: $USER_  root: $ROOT_PATH  (password hidden)"
echo

# 1) TLS handshake + certificate validation (no -k)
if curl "${COMMON[@]}" --ssl-reqd -l "$BASE$ROOT_PATH/" -o /dev/null 2>/tmp/ftp-probe.err; then
  result "explicit FTPS + valid cert:" "OK"
  STRICT=1
else
  result "explicit FTPS + valid cert:" "FAIL ($(head -c 160 /tmp/ftp-probe.err | tr '\n' ' '))"
  STRICT=0
fi

# 2) TLS without certificate validation, to separate "no TLS" from "bad certificate"
if curl "${COMMON[@]}" --ssl-reqd -k -l "$BASE$ROOT_PATH/" -o /dev/null 2>/tmp/ftp-probe.err; then
  result "explicit FTPS, cert ignored:" "OK"
  LOOSE=1
else
  result "explicit FTPS, cert ignored:" "FAIL ($(head -c 160 /tmp/ftp-probe.err | tr '\n' ' '))"
  LOOSE=0
fi

# 3) plain FTP, for comparison
if curl "${COMMON[@]}" -l "$BASE$ROOT_PATH/" -o /dev/null 2>/dev/null; then result "plain FTP:" "OK"; else result "plain FTP:" "FAIL"; fi

# 4) optional write test (creates and removes one tiny file under <root>/_probe/)
if [ "$WRITE_TEST" = 1 ]; then
  TLS_ARGS=(--ssl-reqd); [ "$STRICT" = 0 ] && [ "$LOOSE" = 1 ] && TLS_ARGS=(--ssl-reqd -k)
  NAME="probe-$(date +%s).txt"
  if printf 'probe' | curl "${COMMON[@]}" "${TLS_ARGS[@]}" --ftp-create-dirs -T - "$BASE$ROOT_PATH/_probe/$NAME" 2>/dev/null \
     && curl "${COMMON[@]}" "${TLS_ARGS[@]}" -Q "-DELE $ROOT_PATH/_probe/$NAME" "$BASE/" -o /dev/null 2>/dev/null; then
    result "write + delete (TLS):" "OK"
  else
    result "write + delete (TLS):" "FAIL"
  fi
fi

echo
if [ "$STRICT" = 1 ]; then
  echo "VERDICT: set FTP_SECURE=explicit in $ENV_FILE (certificate is valid)."
elif [ "$LOOSE" = 1 ]; then
  echo "VERDICT: TLS works but the certificate is not trusted for this host name."
  echo "         Ask ParsPack for a valid certificate. Do NOT set FTP_TLS_REJECT_UNAUTHORIZED=false for production."
else
  echo "VERDICT: no working TLS. Keep FTP_SECURE=none and keep the accepted-risk note in CLAUDE.md."
fi
