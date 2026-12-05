#!/usr/bin/env bash
# Phase 6.1.1 — security tests for scripts/vps/preflight.sh. Uses ONLY synthetic credentials (every marker contains "SYNTH").
# Fakes: a `docker` shim that logs every call, decoy processes with secrets in their arguments, a daemon.json fixture with
# proxy/auth secrets, and (optionally) a TCP listener on port 22 to prove it is not probed by default.
set -uo pipefail
HERE="$(cd "$(dirname "$0")/../.." && pwd)"; S="$HERE/scripts/vps/preflight.sh"
T="$(mktemp -d)"; chmod 700 "$T"; PIDS=(); fail=0
cleanup() { for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null; done; rm -rf "$T"; }; trap cleanup EXIT
ok() { echo "PASS  $1"; }; bad() { echo "FAIL  $1"; fail=1; }
yes_() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }
mkdir -p "$T/bin" "$T/priv"; chmod 700 "$T/priv"; export DOCKER_LOG="$T/docker.log"; : > "$DOCKER_LOG"

# ---- fixtures -------------------------------------------------------------------------------------------------------------
cat > "$T/bin/docker" <<'DK'
#!/usr/bin/env bash
echo "$*" >> "$DOCKER_LOG"
case "$1" in
  --version) echo "Docker version 29.0.0, build fake";;
  compose) case "$2" in version) echo "Docker Compose version v5.0.0";; *) echo "compose-called $*";; esac;;
  info) echo "ServerVersion=29.0.0 Driver=overlay2 LiveRestore=true Mirrors=[https://mirroruser:SYNTHMIRRORPASS@mirror.example.com/]";;
  ps) if [[ "$*" == *table* ]]; then printf 'NAMES\tIMAGE\tSTATUS\tPORTS\nstorefront-app\timg\tUp\t127.0.0.1:3000->3000/tcp\n'; else echo storefront-app; fi;;
  network) echo "NAME DRIVER SCOPE"; echo "bridge bridge local";;
  volume) echo "DRIVER VOLUME NAME";;
  images) echo "REPOSITORY TAG SIZE";;
  system) echo "TYPE TOTAL"; echo "Authorization: Bearer SYNTHBEARERVALUE123456"; echo "backup password=SYNTHEQPW"; echo "ref ghp_style SYNTHPLAIN";;
  stats) echo "    storefront-app: mem 100MiB";;
  *) echo "UNEXPECTED $*";;
esac
DK
chmod +x "$T/bin/docker"
cat > "$T/daemon.json" <<'JS'
{"log-driver":"json-file","log-opts":{"max-size":"10m","max-file":"3","labels-secret":"SYNTHOPT"},"live-restore":true,
 "registry-mirrors":["https://mirroruser:SYNTHMIRRORPASS@docker.arvancloud.ir/some/path?token=SYNTHQUERY"],
 "proxies":{"http-proxy":"http://proxyuser:SYNTHPROXYPASS@10.0.0.9:3128","https-proxy":"http://proxyuser:SYNTHPROXYPASS@10.0.0.9:3128"},
 "auths":{"registry.example.com":{"auth":"SYNTHAUTHB64=="}},"tlskey":"/etc/docker/SYNTHKEYPATH.pem","my-token":"SYNTHTOKEN2","hosts":["tcp://0.0.0.0:2375"]}
JS
mkdir -p "$T/decoydb"; head -c 1000000 /dev/zero > "$T/decoydb/f"
cat > "$T/mongod.conf" <<CF
net:
  bindIp: 127.0.0.1
  port: SYNTH TOKEN VALUE WITH SPACES
security:
  authorization: enabled
  keyFile: /etc/SYNTHKEYFILEINCONF
  clusterAuthMode: SYNTHAUTHMODE
storage:
  dbPath: $T/decoydb
  wiredTiger:
    engineConfig:
      cacheSizeGB: 1
password: SYNTHCONFPW
CF
cp /bin/bash "$T/mongod"
"$T/mongod" -c 'sleep 240; true' x --dbpath "$T/decoydb" --wiredTigerCacheSizeGB 1.5 --config "$T/mongod.conf" --keyFile /etc/SYNTHKEYFILEPATH \
  --password SYNTHMONGOPW --setParameter authenticationMechanisms=SYNTHMECH "mongodb://u:SYNTHMONGOURI@h.example/db" & PIDS+=($!)
python3 -c 'import time
x = bytearray(400 * 1024 * 1024)
for i in range(0, len(x), 4096): x[i] = 1
time.sleep(240)' --token SYNTHTOKENARG "mongodb://admin:SYNTHURIPASS@10.0.0.5:27017/db" --password SYNTHPWARG & PIDS+=($!)
sleep 3

export PATH="$T/bin:$PATH" PREFLIGHT_DAEMON_JSON="$T/daemon.json" PREFLIGHT_DIR="$T/priv" PREFLIGHT_PUBLIC_IP=127.0.0.1
run() { bash "$S" "$@" > "$T/out.txt" 2>&1; local rc=$?; sleep 1; return $rc; }
report() { ls -1t "$T"/priv/preflight-*.txt 2>/dev/null | head -1; }
absent() { ! grep -q "$1" "$T/out.txt" "$(report)" 2>/dev/null; }

echo "== default run (--no-mirror): secrets, arguments, daemon.json =="
: > "$DOCKER_LOG"; run --no-mirror; RC=$?
yes_ "default run succeeds (exit 0)" "[ $RC = 0 ]"
yes_ "1. MongoDB URI credentials never appear (process args and the host mongod)" "absent SYNTHURIPASS && absent SYNTHMONGOURI && absent 'admin:' && absent 'u:SYNTH'"
yes_ "2. --token / --password argument values never appear" "absent SYNTHTOKENARG && absent SYNTHPWARG && absent SYNTHMONGOPW && absent -- '--token'"
yes_ "3. daemon.json proxy, mirror, auth and token secrets never appear" "absent SYNTHPROXYPASS && absent SYNTHMIRRORPASS && absent SYNTHAUTHB64 && absent SYNTHTOKEN2 && absent SYNTHQUERY && absent SYNTHKEYPATH && absent SYNTHOPT"
yes_ "3b. daemon.json: approved fields ARE reported" "grep -q 'live-restore: true' $T/out.txt && grep -q 'log-driver: json-file' $T/out.txt && grep -q 'log-opts.max-size: 10m' $T/out.txt && grep -q 'https://docker.arvancloud.ir' $T/out.txt"
yes_ "3c. daemon.json: unapproved keys are listed by NAME only" "grep -q 'other keys present (NAMES ONLY' $T/out.txt && grep -q 'proxies' $T/out.txt && grep -q 'auths' $T/out.txt"
yes_ "3d. the raw file is never printed (no brace/quote JSON line)" "! grep -qE '^\s*\{\"log-driver|\"proxies\"' $T/out.txt"
yes_ "4. process list shows only PID/user/executable/RSS/CPU/threads" "grep -E 'pid [0-9]+ +user .* RSS +[0-9]+ MiB +cpu' $T/out.txt | grep -q python3 && absent bytearray && absent 'time.sleep' && absent authenticationMechanisms && absent SYNTHMECH"
yes_ "4b. host mongod: only allowlisted flags are printed" "grep -q -- '--dbpath $T/decoydb' $T/out.txt && grep -q -- '--wiredTigerCacheSizeGB 1.5' $T/out.txt && grep -qE '\(([0-9]+) other argument\(s\) not printed\)' $T/out.txt"
yes_ "4c. host mongod: config values must look harmless, secrets in config never printed" "grep -q 'bindIp: 127.0.0.1' $T/out.txt && grep -q 'authorization: enabled' $T/out.txt && grep -q 'port: <not printed>' $T/out.txt && absent SYNTHKEYFILEINCONF && absent SYNTHAUTHMODE && absent SYNTHCONFPW"
yes_ "4d. redaction safety net masks Bearer / password=value / URI credentials from any tool output" "absent SYNTHBEARERVALUE && absent SYNTHEQPW && grep -q 'Bearer \*\*\*' $T/out.txt && grep -q '://\*\*\*@' $T/out.txt"
yes_ "11. existing behaviour intact: memory, sizing modes, docker and disk sections present" "grep -q 'MemTotal' $T/out.txt && grep -q 'mode: conservative' $T/out.txt && grep -q 'mode: bounded' $T/out.txt && grep -q 'mode: measured' $T/out.txt && grep -q '5. DOCKER' $T/out.txt && grep -q 'ok: no container storefront-mongo' $T/out.txt && grep -q '6. DISK' $T/out.txt"

echo "== report location and permissions =="
R="$(report)"
yes_ "6. report file exists and is mode 0600" "[ -n '$R' ] && [ \"\$(stat -c %a '$R')\" = 600 ]"
yes_ "6b. the report directory is mode 0700" "[ \"\$(stat -c %a '$T/priv')\" = 700 ]"
yes_ "5. default report path is outside the repository" "p=\$(env -u PREFLIGHT_DIR -u PREFLIGHT_OUT bash '$S' --print-report-path); case \"\$p/\" in '$HERE'/*) false;; *) true;; esac && [[ \"\$p\" = /root/vps-preflight/* || \"\$p\" = */.local/state/vps-preflight/* ]]"
yes_ "5b. PREFLIGHT_DIR inside the repository is refused" "PREFLIGHT_DIR='$HERE/docs' bash '$S' --print-report-path >/dev/null 2>&1; [ \$? = 2 ]"
yes_ "5c. PREFLIGHT_OUT inside the repository is refused" "PREFLIGHT_OUT='$HERE/docs/x.txt' bash '$S' --print-report-path >/dev/null 2>&1; [ \$? = 2 ]"
yes_ "5d. a world-writable directory (/tmp) is refused" "PREFLIGHT_OUT='/tmp/pf-$$.txt' bash '$S' --print-report-path >/dev/null 2>&1; [ \$? = 2 ]"
yes_ "5e. a relative path is refused" "PREFLIGHT_OUT='rel.txt' bash '$S' --print-report-path >/dev/null 2>&1; [ \$? = 2 ]"
touch "$T/priv/exists.txt"; ln -s "$T/priv/exists.txt" "$T/priv/link.txt"
yes_ "5f. an existing file is never overwritten" "PREFLIGHT_OUT='$T/priv/exists.txt' bash '$S' --print-report-path >/dev/null 2>&1; [ \$? = 2 ]"
yes_ "5g. a symlink is refused" "PREFLIGHT_OUT='$T/priv/link.txt' bash '$S' --print-report-path >/dev/null 2>&1; [ \$? = 2 ]"
yes_ "5h. an explicit safe path works and is created 0600" "PREFLIGHT_OUT='$T/priv/explicit.txt' bash '$S' --no-mirror --no-probe >/dev/null 2>&1; sleep 1; [ \"\$(stat -c %a '$T/priv/explicit.txt')\" = 600 ]"

echo "== optional checks are OFF by default =="
yes_ "7. docker compose validation is NOT run by default" "! grep -qE '^compose -f' $DOCKER_LOG && ! grep -q 'config -q' $DOCKER_LOG && grep -q 'compose file syntax: skipped (default)' $T/out.txt"
yes_ "docker was only used with read-only subcommands" "! grep -qE '^(run|rm|rmi|stop|start|restart|kill|pull|push|create|exec|build|load|save|tag|commit|cp|update|pause|login|logout|prune|volume (create|rm|prune)|network (create|rm|prune|connect)|system prune|compose (up|down|run|start|stop|restart|pull|create|build|exec|rm))' $DOCKER_LOG"
: > "$DOCKER_LOG"; run --no-mirror --no-probe --compose-check
yes_ "10. --compose-check runs the parse-only validation (config -q) and nothing else from compose" "grep -qE '^compose -f .*docker-compose.mongo.yml config -q' $DOCKER_LOG && ! grep -qE '^compose .* (up|down|run|start|pull)' $DOCKER_LOG && grep -q 'exit=0' $T/out.txt"

echo "== TCP probes =="
python3 - 22 "$T/p22.log" <<'PY' & PIDS+=($!)
import socket, sys
port, log = int(sys.argv[1]), sys.argv[2]
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
try: s.bind(("127.0.0.1", port))
except Exception as e: open(log + ".nobind", "w").write(str(e)); sys.exit(0)
s.listen(5); open(log + ".ready", "w").write("1")
while True:
    c, _ = s.accept(); open(log, "a").write("conn\n"); c.close()
PY
python3 - 18080 "$T/p18080.log" <<'PY' & PIDS+=($!)
import socket, sys
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(("127.0.0.1", 18080)); s.listen(5)
open(sys.argv[2] + ".ready", "w").write("1")
while True:
    c, _ = s.accept(); open(sys.argv[2], "a").write("conn\n"); c.close()
PY
sleep 1
run --no-mirror
yes_ "9. default probe list is 80,443,3000,27017 (no 22)" "grep -qE 'ports: 80 443 3000 27017' $T/out.txt && ! grep -qE '127.0.0.1:22 ' $T/out.txt"
if [ -e "$T/p22.log.ready" ]; then
  yes_ "9b. a real listener on port 22 received NO connection from the default run" "[ ! -s '$T/p22.log' ]"
else echo "SKIP  9b. cannot bind port 22 here ($(cat "$T/p22.log.nobind" 2>/dev/null)); covered by the output assertion above"; fi
run --no-mirror --probe-ports 18080,18081
yes_ "10b. --probe-ports probes exactly the listed ports: open vs closed" "grep -q '127.0.0.1:18080 OPEN' $T/out.txt && grep -q '127.0.0.1:18081 closed' $T/out.txt && [ -s '$T/p18080.log' ]"
if [ -e "$T/p22.log.ready" ]; then run --no-mirror --probe-ports 22; yes_ "10c. port 22 is probed ONLY when explicitly listed" "[ -s '$T/p22.log' ] && grep -q '127.0.0.1:22 OPEN' $T/out.txt"; fi
run --no-mirror --no-probe
yes_ "10d. --no-probe sends nothing" "! grep -qE '127.0.0.1:[0-9]+ (OPEN|closed)' $T/out.txt && grep -q 'TCP probes: skipped (--no-probe)' $T/out.txt"
yes_ "9c. invalid --probe-ports value is rejected" "bash '$S' --probe-ports '80;rm -rf /' >/dev/null 2>&1; [ \$? = 1 ]"

echo "== static guarantees =="
CODE="$(grep -vE '^[[:space:]]*#' "$S")"
yes_ "never touches /opt/storefront/secrets or a secrets env file (outside comments and printed text)" "! printf '%s' \"\$CODE\" | grep -vE '^[[:space:]]*(echo|sec) ' | grep -qE 'secrets|\\.env'"
yes_ "no environment dump, no mongo clients, no sysctl write, no service control, no pull/run (outside comments)" "! grep -qE 'printenv|export -p|mongosh |mongodump|mongorestore|sysctl -w|systemctl (start|stop|restart|enable|disable)|docker (pull|run|rm|stop|start|restart)' <<<\"\$(printf '%s' \"\$CODE\" | grep -vE '^\s*(echo|sec) ')\""
yes_ "disk usage measures the repo directory, not the whole /opt/storefront" "grep -q 'du -sm /var/lib/docker /opt/storefront/repo' '$S' && ! grep -qE 'du -sm [^|]*/opt/storefront( |\")' '$S'"
exit $fail
