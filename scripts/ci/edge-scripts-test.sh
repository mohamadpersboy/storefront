#!/usr/bin/env bash
# Phase 9 — tests for edge.sh (preflight, setup, up), cert-issue.sh and cert-renew.sh with FAKE docker/ss/ufw/getent.
# Checks: IMAGE_TAG comes from state/current (+ error handling), edge.env defaults, preflight is read-only and
# never executes edge.env, DNS and ufw handling. Never talks to a real Docker daemon or the network.
set -uo pipefail
[ "$(id -u)" = 0 ] || exec sudo -E env "PATH=$PATH" bash "$0" "$@"   # setup chowns to uid 101
cd "$(dirname "$0")/../.."
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT; PASS=0; FAIL=0; ROWS=()
ok() { PASS=$((PASS+1)); ROWS+=("PASS  $1"); }; bad() { FAIL=$((FAIL+1)); ROWS+=("FAIL  $1 -> $2"); echo "::error title=edge-scripts::$1 -> $2"; }
chk() { local n="$1"; shift; local o; if o="$("$@" 2>&1)"; then ok "$n"; else bad "$n" "$(echo "$o" | tail -2 | tr -d '\r\n%' | cut -c1-300)"; fi; }
BASE="$T/sf"; mkdir -p "$BASE/state" "$T/bin" "$T/binuser"
LOG="$T/docker.log"

cat > "$T/bin/docker" <<'D'
#!/usr/bin/env bash
echo "TAG=${IMAGE_TAG:-<unset>} $*" >> "$FAKE_LOG"
case "$1" in
  info) exit 0 ;; --version) echo "Docker version 29.10.1 (fake)"; exit 0 ;;
  compose) [ "$2" = version ] && { echo "Docker Compose version v5.8.1 (fake)"; exit 0; }; exit 0 ;;
  ps) printf 'storefront-app\tUp 1 hour (healthy)\nstorefront-mongo\tUp 1 hour (healthy)\n'; exit 0 ;;
  network) echo "storefront_db internal=true"; exit 0 ;;
esac
exit 0
D
cat > "$T/bin/ss" <<'D'
#!/usr/bin/env bash
printf 'State Recv-Q Send-Q Local Address:Port Peer Address:Port\nLISTEN 0 128 0.0.0.0:22 0.0.0.0:*\n'
[ -n "${FAKE_LISTEN80:-}" ] && printf 'LISTEN 0 128 0.0.0.0:80 0.0.0.0:*\n'; exit 0
D
cat > "$T/bin/getent" <<'D'
#!/usr/bin/env bash
host="$2"; var="FAKE_DNS_$(echo "$host" | tr 'a-z.-' 'A-Z__')"; ip="${!var:-}"
[ -n "$ip" ] && echo "$ip STREAM $host"; exit 0
D
cat > "$T/bin/ufw" <<'D'
#!/usr/bin/env bash
echo "Status: active (fake ufw)"; echo "22/tcp ALLOW Anywhere"
D
chmod +x "$T/bin/"*
# non-root variants: fake id says 1000; fake sudo either refuses or runs the command
cp "$T/bin/"* "$T/binuser/"
printf '#!/usr/bin/env bash\n[ "$1" = "-u" ] && echo 1000 || /usr/bin/id "$@"\n' > "$T/binuser/id"
printf '#!/usr/bin/env bash\necho "sudo: a password is required" >&2; exit 1\n' > "$T/binuser/sudo"
mkdir -p "$T/binuser_ok"; cp "$T/binuser/"* "$T/binuser_ok/"
printf '#!/usr/bin/env bash\nif [ "$1" = "-n" ]; then shift; fi\nPATH="%s:$PATH" exec "$@"\n' "$T/bin" > "$T/binuser_ok/sudo"
chmod +x "$T/binuser/"* "$T/binuser_ok/"*

export STOREFRONT_DIR="$BASE" FAKE_LOG="$LOG"
E="bash scripts/vps/edge.sh"
pfo() { local p="$1"; shift; env "$@" PATH="$p:$PATH" bash scripts/vps/edge.sh preflight >"$T/o" 2>&1; cat "$T/o"; }
snap() { (cd "$BASE" && find . -printf '%p %m %u %s %T@\n' | sort | sha256sum); }

# ---------- setup defaults
PATH="$T/bin:$PATH" $E setup >"$T/setup.out" 2>&1
chk "01 setup writes the phase 9 defaults (staging domain, empty EXTRA_NAMES, e-mail, HSTS 0)" bash -c "
  f=$BASE/edge.env; grep -qx 'DOMAIN=staging.saghatchi.ir' \$f && grep -qx 'EXTRA_NAMES=' \$f && grep -qx 'CERTBOT_EMAIL=Persboy.dev@gmail.com' \$f && grep -qx 'HSTS_MAX_AGE=0' \$f && grep -qx 'EDGE_MODE=bootstrap' \$f"
chk "02 edge.env is mode 0600" bash -c "[ \"\$(stat -c %a $BASE/edge.env)\" = 600 ]"
chk "03 default config does NOT contain saghatchi.ir or www (only the staging name)" bash -c "! grep -E 'server_name' $BASE/nginx/conf.d/default.conf | grep -q 'www' ; ! grep -vE '^\s*#' $BASE/nginx/conf.d/default.conf | grep -q 'saghatchi.ir'"
chk "04 alerts stay journal-only: no alert.env, no alert-hook created, no SMS setting" bash -c "[ ! -e $BASE/secrets ] && [ ! -e $BASE/alert-hook.sh ] && ! grep -qE '^(SMSIR|ALERT_SMS_ENABLE|ALERT_MOBILES)' $BASE/edge.env"
chk "05 setup starts nothing (no docker call)" bash -c "[ ! -s $LOG ] || ! grep -qE 'compose .*(up|run)|docker (run|start)' $LOG"
echo 'DOMAIN=custom.example' > "$BASE/edge.env.keep"; cp "$BASE/edge.env" "$T/edge.before"
PATH="$T/bin:$PATH" $E setup >/dev/null 2>&1
chk "06 second setup does not overwrite an existing edge.env" cmp "$BASE/edge.env" "$T/edge.before"

# ---------- IMAGE_TAG handling: edge.sh up
: > "$LOG"; rm -f "$BASE/state/current"
chk "07 up without state/current fails with a clear message and runs no compose command" bash -c "
  out=\$(PATH=$T/bin:\$PATH $E up 2>&1); rc=\$?; [ \$rc != 0 ] && echo \"\$out\" | grep -q 'state/current' && ! grep -q 'compose' $LOG"
: > "$BASE/state/current"
chk "08 up with an EMPTY state/current fails" bash -c "! PATH=$T/bin:\$PATH $E up"
printf 'abc;rm -rf x\n' > "$BASE/state/current"
chk "09 up with an INVALID tag fails and runs no compose command" bash -c "! PATH=$T/bin:\$PATH $E up && ! grep -q compose $LOG"
printf '0123456789abcdef0123456789abcdef01234567\n' > "$BASE/state/current"
: > "$LOG"; PATH="$T/bin:$PATH" $E up >/dev/null 2>&1; rc=$?
chk "10 up with a valid tag succeeds" test $rc = 0
chk "11 compose config and compose up both get IMAGE_TAG from the file" bash -c "
  grep -q 'TAG=0123456789abcdef0123456789abcdef01234567 compose .* config -q' $LOG && grep -q 'TAG=0123456789abcdef0123456789abcdef01234567 compose .* up -d nginx' $LOG"
chk "12 compose up targets only nginx (never app/mongo)" bash -c "grep 'up -d' $LOG | grep -v ' nginx\$' | grep -q . && exit 1 || exit 0"

# ---------- cert-issue.sh / cert-renew.sh
: > "$LOG"; PATH="$T/bin:$PATH" bash scripts/vps/cert-issue.sh --staging >/dev/null 2>&1; rc=$?
chk "13 cert-issue --staging passes the tag, domain, e-mail and --staging to certbot" bash -c "[ $rc = 0 ] && grep -q 'TAG=0123456789abcdef0123456789abcdef01234567 compose' $LOG && grep 'run --rm certbot' $LOG | grep -q -e '--staging' && grep 'run --rm certbot' $LOG | grep -q 'staging.saghatchi.ir' && grep 'run --rm certbot' $LOG | grep -q 'Persboy.dev@gmail.com' && ! grep 'run --rm certbot' $LOG | grep -q ' www\\.'"
: > "$LOG"; PATH="$T/bin:$PATH" bash scripts/vps/cert-renew.sh >/dev/null 2>&1; rc=$?
chk "14 cert-renew passes IMAGE_TAG to the certbot run" bash -c "[ $rc = 0 ] && grep -q 'TAG=0123456789abcdef0123456789abcdef01234567 compose .* run --rm certbot' $LOG"
mv "$BASE/state/current" "$BASE/state/current.bak"; : > "$LOG"
chk "15 cert-issue without state/current fails, no docker call" bash -c "! PATH=$T/bin:\$PATH bash scripts/vps/cert-issue.sh --staging 2>$T/e1 && grep -q 'state/current' $T/e1 && [ ! -s $LOG ]"
chk "16 cert-renew without state/current fails, no docker call" bash -c "! PATH=$T/bin:\$PATH bash scripts/vps/cert-renew.sh 2>$T/e2 && grep -q 'state/current' $T/e2 && [ ! -s $LOG ]"
mv "$BASE/state/current.bak" "$BASE/state/current"

# ---------- edge.env is never executed
cp "$BASE/edge.env" "$T/edge.good"
printf 'FOO=$(touch %s/PWNED1)\ntouch %s/PWNED2\n' "$T" "$T" >> "$BASE/edge.env"
PATH="$T/bin:$PATH" $E up >/dev/null 2>&1; PATH="$T/bin:$PATH" $E preflight >/dev/null 2>&1; PATH="$T/bin:$PATH" bash scripts/vps/cert-renew.sh >/dev/null 2>&1
chk "17 commands inside edge.env are never executed (up, preflight, cert-renew)" bash -c "[ ! -e $T/PWNED1 ] && [ ! -e $T/PWNED2 ]"
cp "$T/edge.good" "$BASE/edge.env"; printf 'DOMAIN=a;touch %s/PWNED3\n' "$T" > "$BASE/edge.env"
chk "18 unsafe characters in DOMAIN are rejected" bash -c "! PATH=$T/bin:\$PATH $E up && [ ! -e $T/PWNED3 ]"
cp "$T/edge.good" "$BASE/edge.env"

# ---------- preflight
: > "$LOG"; before="$(snap)"
FAKE_DNS_STAGING_SAGHATCHI_IR=185.165.28.58 PATH="$T/bin:$PATH" $E preflight > "$T/pf.out" 2>&1; rc=$?
chk "19 preflight exits 0 and prints the finished line" bash -c "[ $rc = 0 ] && grep -q 'preflight finished' $T/pf.out"
chk "20 preflight changed nothing under /opt/storefront (tree snapshot identical)" test "$before" = "$(snap)"
chk "21 preflight called only read-only docker subcommands" bash -c "! grep -E 'docker|TAG' $LOG | grep -E ' (up|run|exec|stop|start|rm|create|pull|restart|kill|network (create|rm)) ' "
chk "22 DNS match for the staging domain is reported" grep -q 'staging.saghatchi.ir -> 185.165.28.58  MATCH' "$T/pf.out"
pfo "$T/bin" FAKE_DNS_STAGING_SAGHATCHI_IR=1.2.3.4 | grep -q 'MISMATCH (expected 185.165.28.58)' && ok "23 DNS mismatch is reported" || bad "23 DNS mismatch is reported" "no MISMATCH line"
pfo "$T/bin" X=1 | grep -q 'staging.saghatchi.ir: no DNS answer' && ok "24 missing DNS record is reported" || bad "24 missing DNS record is reported" "no message"
pfo "$T/bin" FAKE_DNS_SAGHATCHI_IR=9.9.9.9 | grep -q 'saghatchi.ir -> 9.9.9.9  (informational' && ok "25 apex/www are only informational" || bad "25 apex/www are only informational" "missing"
rm -f "$BASE/edge.env"
pfo "$T/bin" X=1 | grep -q 'staging.saghatchi.ir' && ok "26 preflight works without edge.env (defaults to the staging name)" || bad "26 preflight works without edge.env" "no staging line"
cp "$T/edge.good" "$BASE/edge.env"
pfo "$T/bin" FAKE_LISTEN80=1 | grep -q 'BLOCKER: something already listens on 80/443' && ok "27 a listener on port 80 is a blocker" || bad "27 a listener on port 80 is a blocker" "not reported"
PATH="$T/binuser:$PATH" $E preflight > "$T/pf.user" 2>&1; rc=$?
chk "28 non-root without sudo: ufw is reported as 'needs root', preflight still exits 0" bash -c "[ $rc = 0 ] && grep -q 'ufw: needs root' $T/pf.user"
pfo "$T/binuser_ok" X=1 | grep -q 'Status: active (fake ufw)' && ok "29 non-root with working sudo: ufw status is shown" || bad "29 non-root with sudo" "no ufw output"
rm -f "$BASE/state/current"
pfo "$T/bin" X=1 | grep -q 'MISSING: .*state/current' && ok "30 preflight reports a missing state/current" || bad "30 missing state/current" "not reported"

echo; echo "=========== edge scripts test results ==========="; printf '%s\n' "${ROWS[@]}"; echo "PASS=$PASS FAIL=$FAIL"; [ "$FAIL" = 0 ]
