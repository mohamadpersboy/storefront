#!/usr/bin/env bash
# Phase 14 — cutover.sh with FAKE docker and curl: order of steps, refusal before DNS is ready, automatic undo, rollback.
set -uo pipefail
[ "$(id -u)" = 0 ] || exec sudo -E env "PATH=$PATH" bash "$0" "$@"
cd "$(dirname "$0")/../.."
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT; PASS=0; FAIL=0
t() { local n="$1"; shift; if "$@"; then PASS=$((PASS+1)); echo "PASS  $n"; else FAIL=$((FAIL+1)); echo "FAIL  $n"; sed 's/^/      /' "$T/out" | tail -8; fi; }
B="$T/sf"; mkdir -p "$T/bin"
cat > "$T/bin/docker" <<'D'
#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG"
case "$*" in
  *"exec -i storefront-app node -"*) cat >/dev/null; [ -e "$FAKE/dns-ready" ] ;;
  *certbot*--dry-run*) [ ! -e "$FAKE/acme-fails" ] ;;
  *certbot*certonly*) mkdir -p "$STOREFRONT_DIR/letsencrypt/live/saghatchi.ir"; touch "$STOREFRONT_DIR/letsencrypt/live/saghatchi.ir/fullchain.pem" ;;
  ps*) echo storefront-nginx ;;
  inspect*) if [ -e "$FAKE/app-sick" ] && grep -q '^NEXT_PUBLIC_APP_URL=https://saghatchi.ir$' "$STOREFRONT_DIR/.env.production"; then echo unhealthy; else echo healthy; fi ;;
esac
D
cat > "$T/bin/curl" <<'D'
#!/usr/bin/env bash
case "$*" in *cutover-probe*) [ ! -e "$FAKE/nginx-never" ] || exit 52; if [ -e "$FAKE/nginx-slow" ]; then rm "$FAKE/nginx-slow"; exit 52; fi; echo ok ;; *redirect_url*) printf 'https://saghatchi.ir/faq' ;; esac
D
printf '#!/bin/sh\nexit 0\n' > "$T/bin/sleep"; chmod +x "$T/bin/"*
export PATH="$T/bin:$PATH" STOREFRONT_DIR="$B" FAKE="$T" FAKE_LOG="$T/log" HEALTH_TRIES=2
fresh() {
  rm -rf "$B" "$T"/{dns-ready,acme-fails,app-sick,log}; touch "$T/log"
  mkdir -p "$B"/{state,nginx/conf.d,acme-webroot,letsencrypt/live/staging.saghatchi.ir}; echo "$(printf 'a%.0s' {1..40})" > "$B/state/current"
  touch "$B/letsencrypt/live/staging.saghatchi.ir/fullchain.pem"
  printf 'DOMAIN=staging.saghatchi.ir\nEXTRA_NAMES=\nCERTBOT_EMAIL=a@b.ir\nHSTS_MAX_AGE=86400\nEDGE_MODE=production\nMEDIA_DOMAIN=\n' > "$B/edge.env"
  printf 'AUTH_SECRET=topsecretvalue\nNEXT_PUBLIC_APP_URL=https://staging.saghatchi.ir\nZARINPAL_MODE=sandbox' > "$B/.env.production"; chmod 600 "$B/.env.production" "$B/edge.env"
}
c() { bash scripts/vps/cutover.sh "$1" >"$T/out" 2>&1; }
fails() { ! "$@"; }
has() { grep -qx -- "$2" "$B/$1"; }
orig() { has .env.production NEXT_PUBLIC_APP_URL=https://staging.saghatchi.ir && has edge.env DOMAIN=staging.saghatchi.ir && grep -q 'live/staging.saghatchi.ir/' "$B/nginx/conf.d/default.conf"; }
said() { grep -q "$1" "$T/out"; }

fresh; t "switch is refused without prepare" fails c switch
touch "$T/nginx-slow"
t "prepare waits when nginx still answers with the old config" c prepare
touch "$T/nginx-never"
t "prepare fails when the path never answers" fails c prepare
rm "$T/nginx-never"
t "prepare keeps the current address and adds the new names" bash -c "grep -qx 'EXTRA_NAMES=saghatchi.ir www.saghatchi.ir' $B/edge.env"
t "prepare leaves the site address alone" orig
t "certbot (uid 101) owns the challenge directory" test "$(stat -c %u "$B/acme-webroot/.well-known/acme-challenge")" = 101
t "prepare can run twice" c prepare
t "switch is refused while DNS is not ready" fails c switch
t "  and changed nothing, requested no certificate" bash -c "! grep -q certbot $T/log"
touch "$T/dns-ready" "$T/acme-fails"
t "switch stops when the certificate test fails" fails c switch
t "  and the site is unchanged" orig
rm "$T/acme-fails"
t "switch works" c switch
t "  test certificate comes before the real one" bash -c "grep certbot $T/log | grep -v rm.sh | tail -2 | head -1 | grep -q -- --dry-run"
t "  certificate covers the three names" bash -c "grep certonly $T/log | tail -1 | grep -q -- '-d saghatchi.ir -d www.saghatchi.ir -d staging.saghatchi.ir'"
t "  new address is set, other lines and file mode are kept" bash -c "grep -qx NEXT_PUBLIC_APP_URL=https://saghatchi.ir $B/.env.production && grep -qx AUTH_SECRET=topsecretvalue $B/.env.production && grep -qx ZARINPAL_MODE=sandbox $B/.env.production && [ \$(stat -c %a $B/.env.production) = 600 ]"
t "  nginx uses the new certificate and a short HSTS" bash -c "grep -q live/saghatchi.ir/ $B/nginx/conf.d/default.conf && grep -q max-age=300 $B/nginx/conf.d/hsts.inc"
t "  no secret is printed" fails said topsecretvalue
t "second switch and late prepare are refused" bash -c "! bash scripts/vps/cutover.sh switch >/dev/null 2>&1 && ! bash scripts/vps/cutover.sh prepare >/dev/null 2>&1"
t "rollback works" c rollback
t "  everything is back" orig
fresh; touch "$T/dns-ready" "$T/app-sick"; c prepare
t "switch fails when the app is not healthy" fails c switch
t "  and restores itself" orig
echo "PASS=$PASS FAIL=$FAIL"; [ "$FAIL" = 0 ]
