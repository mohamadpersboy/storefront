#!/usr/bin/env bash
# READ-ONLY pre-cutover check: open ports, TLS versions, security headers, closed
# internal routes, and whether Iranian services still resolve without foreign DNS.
# Changes nothing, prints no secrets. Usage: sudo bash final-check.sh [host]
set -uo pipefail
HOST="${1:-staging.saghatchi.ir}"
APP="${APP_CONTAINER:-storefront-app}"
[[ "$HOST" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || { echo "bad host" >&2; exit 2; }
fail=0
ok()  { echo "PASS  $*"; }
bad() { echo "FAIL  $*"; fail=$((fail+1)); }
req() { curl -sS --noproxy '*' --max-time 15 --resolve "$HOST:443:127.0.0.1" --resolve "$HOST:80:127.0.0.1" "$@"; }

echo "== listening on public addresses"
ss -H -tln | awk '{print $4}' | grep -vE '^(127\.|\[::1\]|\[::ffff:127\.)' | sort -u
for p in 27017 3000 3100; do
  if ss -H -tln | awk '{print $4}' | grep -vE '^(127\.|\[::1\]|\[::ffff:127\.)' | grep -qE ":$p\$"; then
    bad "port $p is open to the outside"; else ok "port $p is not public"; fi
done

echo "== TLS ($HOST)"
for v in 1.0 1.1 1.2 1.3; do
  # SECLEVEL=0: otherwise the local OpenSSL refuses 1.0/1.1 itself and hides a weak server
  if req -o /dev/null --ciphers "DEFAULT@SECLEVEL=0" --tlsv$v --tls-max $v "https://$HOST/healthz" 2>/dev/null; then r=on; else r=off; fi
  case "$v:$r" in 1.0:off|1.1:off|1.2:on|1.3:on) ok "TLS $v $r";; *) bad "TLS $v $r";; esac
done
end="$(echo | openssl s_client -connect 127.0.0.1:443 -servername "$HOST" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null)"
[ -n "$end" ] && echo "INFO  certificate $end" || bad "certificate not readable"

echo "== headers and closed routes"
code="$(req -o /dev/null -w '%{http_code}' "http://$HOST/")"
case "$code" in 301|308) ok "http redirects ($code)";; *) bad "http answered $code";; esac
h="$(req -o /dev/null -D - "https://$HOST/" | tr -d '\r' | tr 'A-Z' 'a-z')"
for n in x-content-type-options x-frame-options referrer-policy permissions-policy; do
  grep -q "^$n:" <<<"$h" && ok "$n" || bad "$n missing"; done
grep -q '^strict-transport-security:' <<<"$h" && echo "INFO  HSTS on" || echo "INFO  HSTS off (planned after cutover)"
grep -q '^x-powered-by:' <<<"$h" && bad "x-powered-by is sent" || ok "no x-powered-by"
for u in /api/v1/cron/topup-reconcile /api/internal/warmup; do
  code="$(req -o /dev/null -w '%{http_code}' "https://$HOST$u")"
  [ "$code" = 404 ] && ok "$u closed" || bad "$u answered $code"; done

echo "== DNS (from the app container; the first line is what the site uses)"
docker exec -i "$APP" node - <<'JS' || bad "dns test could not run"
const dns = require("node:dns").promises;
const hosts = ["api.sms.ir", "payment.zarinpal.com", "api.neshan.org", "mabna.shaparak.ir"];
const servers = { site: null, "1.1.1.1": 1, "8.8.8.8": 1, "178.22.122.100": 1, "185.51.200.2": 1 };
(async () => {
  for (const [name, direct] of Object.entries(servers)) {
    const r = new dns.Resolver({ timeout: 3000, tries: 1 });
    if (direct) r.setServers([name]);
    const out = await Promise.all(hosts.map((h) => r.resolve4(h).then((ips) => `${h}=${ips.sort().join(",")}`, (e) => `${h}=${e.code}`)));
    console.log(`INFO  ${name}: ${out.join("  ")}`);
  }
})();
JS
echo "INFO  app resolvers: $(docker inspect -f '{{join .HostConfig.Dns " "}}' "$APP")"
echo "INFO  host resolvers: $(awk '/^(DNS|FallbackDNS)=/{print}' /etc/systemd/resolved.conf /etc/systemd/resolved.conf.d/*.conf 2>/dev/null | tr '\n' ' ') $(grep -h '^nameserver' /run/systemd/resolve/resolv.conf /etc/resolv.conf 2>/dev/null | sort -u | tr '\n' ' ')"

echo "== timers"
systemctl list-timers --all --no-pager 'storefront-*' 2>/dev/null | awk 'NF'
echo "== result: $fail failed"
[ "$fail" -eq 0 ]
