#!/usr/bin/env bash
# Launch day: delete test orders and wallets from the main site's database.
#   sudo bash scripts/vps/launch-cleanup.sh                          # only shows the list, changes nothing
#   sudo bash scripts/vps/launch-cleanup.sh --keep 10007 --apply     # deletes, except order 10007
# --apply works only in sandbox mode, first makes a fresh backup, and asks for a typed confirmation.
# Products, users, addresses, coupons, reviews and settings stay.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
HERE="$(cd "$(dirname "$0")/../.." && pwd)"; DIR="${STOREFRONT_DIR:-/opt/storefront}"
APP="${APP_CONTAINER:-storefront-app}"; BACKUP_UNIT="${BACKUP_UNIT:-storefront-backupctl-production.service}"
APPLY=0; KEEP=""
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1;;
    --keep) [[ "${2:-}" =~ ^[0-9]+$ ]] || { echo "--keep needs an order number" >&2; exit 2; }; KEEP="${KEEP:+$KEEP,}$2"; shift;;
    *) echo "usage: $0 [--keep ORDER]... [--apply]" >&2; exit 2;;
  esac; shift
done
# shellcheck disable=SC1091
. "$DIR/secrets/mongo.secrets.env"
export MONGO_HOSTS="${MONGO_RS_HOST:-mongo:27017}" MONGO_RS=rs0 MONGO_APPDB="$MONGO_APP_DB" \
  MONGO_APPUSER="$MONGO_APP_USER" MONGO_APPPASS="$MONGO_APP_PASSWORD" MONGO_KEEPORDERS="$KEEP"
run() { MONGO_MODE="$1" MONGO_TOKEN="${2:-}" bash "$HERE/scripts/mongo/run-js.sh" launch-cleanup.js; }

LIST="$(run list)" || { echo "$LIST"; echo "stopped; nothing was changed" >&2; exit 1; }
echo "$LIST"
[[ "$LIST" == *"LIST ONLY"* ]] || { echo "the list is incomplete; nothing was changed" >&2; exit 1; }
[ "$APPLY" = 1 ] || exit 0

MODE="$(docker exec "$APP" printenv ZARINPAL_MODE)" || { echo "cannot read the payment mode; nothing was changed" >&2; exit 1; }
[ "$MODE" = sandbox ] || { echo "payment mode is $MODE: real orders may exist. Nothing was changed." >&2; exit 1; }
COUNT="$(sed -n 's/^  orders: \([0-9]*\)$/\1/p' <<<"$LIST")"
read -rp "This deletes $COUNT orders and ALL wallets. Type DELETE $COUNT to continue: " ANSWER
[ "$ANSWER" = "DELETE $COUNT" ] || { echo "cancelled; nothing was changed" >&2; exit 1; }
echo "making a fresh backup first (a few minutes) ..."
systemctl start "$BACKUP_UNIT" || { echo "the backup failed; nothing was changed. See: journalctl -u $BACKUP_UNIT -n 50" >&2; exit 1; }
echo "backup: OK"
OUT="$(run apply "$COUNT")" || { echo "$OUT" | tail -5; echo "cleanup failed; the transaction was rolled back" >&2; exit 1; }
grep '^DONE' <<<"$OUT" || { echo "$OUT" | tail -5; echo "cleanup did not finish" >&2; exit 1; }
