#!/usr/bin/env bash
# F1 (Phase 9) — host-side files for the INDEPENDENT Staging. Idempotent. Never prints a secret value.
#   sudo bash scripts/staging/staging-setup.sh [--regen-env]
# Creates under /opt/storefront-staging (root only, never under /opt/storefront):
#   secrets/mongo-keyfile (999:999, 0400), secrets/mongo.secrets.env (0600, random), mongo.compose.env (0644, non-secret),
#   .env.staging (0600): RANDOM AUTH/OTP/CRON/WARMUP secrets, staging MongoDB URI, staging ParsPack path,
#   Zarinpal sandbox, plus a WHITELIST of external-service keys copied from the Production env file
#   (SMS.ir, ParsPack FTP login, Neshan, Zarinpal merchant id). MONGODB_URI and every secret of Production are NOT copied.
# The Production env file is only READ. Nothing under /opt/storefront is changed.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
DIR="${STAGING_DIR:-/opt/storefront-staging}"
PROD_DIR="${STOREFRONT_DIR:-/opt/storefront}"
PROD_ENV="$PROD_DIR/.env.production"
PROD_MONGO_ENV="$PROD_DIR/mongo.compose.env"
APP_PORT=3100
FTP_ROOT="${STAGING_FTP_ROOT_DIR:-/domains/pz26070.parspack.net/public_html/staging}"
FTP_PUBLIC="${STAGING_FTP_PUBLIC_BASE_URL:-https://media.saghatchi.ir/staging}"
REGEN=0; [ "${1:-}" = "--regen-env" ] && REGEN=1
[ "$DIR" != "$PROD_DIR" ] || { echo "STAGING_DIR must differ from the Production dir" >&2; exit 1; }
SEC="$DIR/secrets"; ENVF="$DIR/.env.staging"; COMPOSE_ENV="$DIR/mongo.compose.env"
install -d -m 0755 "$DIR"; install -d -m 0700 "$SEC"

rnd()  { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32; }
hex()  { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

# 1) Mongo keyfile + users (new, random, independent from Production)
if [ ! -f "$SEC/mongo-keyfile" ]; then ( umask 077; openssl rand -base64 756 > "$SEC/mongo-keyfile" ); echo "keyfile created"; else echo "keyfile exists (kept)"; fi
chown 999:999 "$SEC/mongo-keyfile"; chmod 0400 "$SEC/mongo-keyfile"
if [ ! -f "$SEC/mongo.secrets.env" ]; then
  ( umask 077; {
    echo "# F1 staging — generated $(date -u +%FT%TZ) — do not commit, do not paste anywhere"
    echo "MONGO_ROOT_USER=stg_root"; echo "MONGO_ROOT_PASSWORD=$(rnd)"
    echo "MONGO_APP_DB=carpet_staging"; echo "MONGO_APP_USER=stg_app"; echo "MONGO_APP_PASSWORD=$(rnd)"
    echo "MONGO_BACKUP_USER=stg_backup"; echo "MONGO_BACKUP_PASSWORD=$(rnd)"
  } > "$SEC/mongo.secrets.env" )
  echo "mongo secrets created"
else echo "mongo secrets exist (kept)"; fi
chown root:root "$SEC/mongo.secrets.env"; chmod 0600 "$SEC/mongo.secrets.env"

# 2) non-secret compose values. Same pinned Mongo image as Production (already pulled, no new pull). Small fixed sizing.
if [ ! -f "$COMPOSE_ENV" ]; then
  [ -f "$PROD_MONGO_ENV" ] || { echo "missing $PROD_MONGO_ENV (needed only to reuse the pinned Mongo image name)" >&2; exit 1; }
  img="$(sed -n 's/^MONGO_IMAGE=//p' "$PROD_MONGO_ENV" | head -1)"
  [ -n "$img" ] || { echo "MONGO_IMAGE not found in $PROD_MONGO_ENV" >&2; exit 1; }
  { echo "# NON-secret staging compose values (generated $(date -u +%FT%TZ))"
    echo "MONGO_IMAGE=$img"; echo "MONGO_WT_CACHE_GB=0.5"; echo "MONGO_MEM_LIMIT=1g"; echo "MONGO_OPLOG_MB=256"
    echo "MONGO_KEYFILE=$SEC/mongo-keyfile"; } > "$COMPOSE_ENV"
  chmod 0644 "$COMPOSE_ENV"; echo "compose env written"
else echo "compose env exists (kept)"; fi

# 3) app env file
if [ -f "$ENVF" ] && [ "$REGEN" = 0 ]; then
  echo ".env.staging exists (kept; use --regen-env to rebuild)"
else
  [ -f "$PROD_ENV" ] || { echo "missing $PROD_ENV (only READ, to copy external-service keys)" >&2; exit 1; }
  getprod() { grep -E "^$1=.+" "$PROD_ENV" | head -1 | cut -d= -f2- || true; }
  missing=""
  for k in FTP_HOST FTP_USER FTP_PASSWORD SMS_IR_API_KEY SMS_IR_LINE_NUMBER SMS_IR_OTP_TEMPLATE_ID ZARINPAL_MERCHANT_ID; do
    [ -n "$(getprod "$k")" ] || missing="$missing $k"
  done
  [ -z "$missing" ] || { echo "missing in the Production env file (names only):$missing" >&2; exit 1; }
  ftp_port="$(getprod FTP_PORT)"; ftp_secure="$(getprod FTP_SECURE)"; ftp_tls="$(getprod FTP_TLS_REJECT_UNAUTHORIZED)"; neshan="$(getprod NEXT_PUBLIC_NESHAN_API_KEY)"
  [[ "$FTP_ROOT" != *..* && "$FTP_ROOT" == /* ]] || { echo "bad FTP root path" >&2; exit 1; }
  source "$SEC/mongo.secrets.env"
  [[ "$MONGO_APP_USER" =~ ^[A-Za-z0-9_]+$ && "$MONGO_APP_PASSWORD" =~ ^[A-Za-z0-9]+$ && "$MONGO_APP_DB" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "unexpected Mongo credential characters" >&2; exit 1; }
  TMP="$(mktemp "$ENVF.tmp.XXXXXX")"; trap 'rm -f "$TMP"' EXIT
  {
    echo "# F1 staging env — generated $(date -u +%FT%TZ) — never commit, never paste"
    echo "NODE_ENV=production"
    echo "NEXT_PUBLIC_APP_URL=http://localhost:$APP_PORT"
    echo "NEXT_PUBLIC_NESHAN_API_KEY=${neshan:-staging-dummy-public-key}"
    echo "MONGODB_URI=mongodb://${MONGO_APP_USER}:${MONGO_APP_PASSWORD}@mongo:27017/${MONGO_APP_DB}?replicaSet=rs0&authSource=admin"
    echo "AUTH_SECRET=$(hex)$(hex)"; echo "OTP_HASH_SECRET=$(hex)$(hex)"
    echo "CRON_SECRET=$(hex)"; echo "WARMUP_SECRET=$(hex)"
    echo "FTP_HOST=$(getprod FTP_HOST)"; echo "FTP_PORT=${ftp_port:-21}"; echo "FTP_USER=$(getprod FTP_USER)"; echo "FTP_PASSWORD=$(getprod FTP_PASSWORD)"
    [ -z "$ftp_secure" ] || echo "FTP_SECURE=$ftp_secure"
    [ -z "$ftp_tls" ] || echo "FTP_TLS_REJECT_UNAUTHORIZED=$ftp_tls"
    echo "FTP_ROOT_DIR=$FTP_ROOT"; echo "FTP_PUBLIC_BASE_URL=$FTP_PUBLIC"
    echo "SMS_IR_API_KEY=$(getprod SMS_IR_API_KEY)"; echo "SMS_IR_LINE_NUMBER=$(getprod SMS_IR_LINE_NUMBER)"; echo "SMS_IR_OTP_TEMPLATE_ID=$(getprod SMS_IR_OTP_TEMPLATE_ID)"
    echo "PAYMENT_GATEWAY=zarinpal"; echo "ZARINPAL_MODE=sandbox"; echo "ZARINPAL_MERCHANT_ID=$(getprod ZARINPAL_MERCHANT_ID)"
    echo "NOTIFICATION_TIMEZONE=Asia/Tehran"
  } > "$TMP"
  chown root:root "$TMP"; chmod 0600 "$TMP"; mv -f "$TMP" "$ENVF"; trap - EXIT
  echo ".env.staging written"
fi
chown root:root "$ENVF"; chmod 0600 "$ENVF"

# 4) safety assertions (values never printed)
if [ -f "$PROD_ENV" ]; then
  p_uri="$(grep -E '^MONGODB_URI=' "$PROD_ENV" | head -1 | cut -d= -f2- || true)"; s_uri="$(grep -E '^MONGODB_URI=' "$ENVF" | head -1 | cut -d= -f2-)"
  [ -z "$p_uri" ] || [ "$p_uri" != "$s_uri" ] || { echo "ABORT: staging MONGODB_URI equals Production" >&2; exit 1; }
  p_auth="$(grep -E '^AUTH_SECRET=' "$PROD_ENV" | head -1 | cut -d= -f2- || true)"; s_auth="$(grep -E '^AUTH_SECRET=' "$ENVF" | head -1 | cut -d= -f2-)"
  [ -z "$p_auth" ] || [ "$p_auth" != "$s_auth" ] || { echo "ABORT: staging AUTH_SECRET equals Production" >&2; exit 1; }
fi
grep -q '^MONGODB_URI=mongodb://[^@]*@mongo:27017/carpet_staging?' "$ENVF" || { echo "ABORT: staging MONGODB_URI does not point to mongo/carpet_staging" >&2; exit 1; }
grep -q '^ZARINPAL_MODE=sandbox$' "$ENVF" || { echo "ABORT: ZARINPAL_MODE is not sandbox" >&2; exit 1; }

echo; echo "== result (no secret values shown) =="
stat -c '%A %U:%G %n' "$DIR" "$SEC" "$SEC/mongo-keyfile" "$SEC/mongo.secrets.env" "$COMPOSE_ENV" "$ENVF"
echo "keys in .env.staging:"; sed -E 's/=.*//; /^#/d; /^$/d' "$ENVF" | sort | tr '\n' ' '; echo
echo "non-secret values:"; grep -E '^(NEXT_PUBLIC_APP_URL|FTP_ROOT_DIR|FTP_PUBLIC_BASE_URL|PAYMENT_GATEWAY|ZARINPAL_MODE|FTP_SECURE|FTP_PORT)=' "$ENVF" | sed 's/^/  /'
sed -n 's/^\(MONGO_IMAGE\|MONGO_WT_CACHE_GB\|MONGO_MEM_LIMIT\|MONGO_OPLOG_MB\)=/  \1=/p' "$COMPOSE_ENV" | sed 's#@sha256:\(.\{12\}\).*#@sha256:\1…#'
echo "Production was only READ ($PROD_ENV, $PROD_MONGO_ENV)."
