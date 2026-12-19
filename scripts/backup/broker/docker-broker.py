#!/usr/bin/env python3
"""Fixed-function Docker broker (Phase 10.3). Runs as root under systemd socket activation (Accept=yes): one process per
connection, stdin/stdout = the connection. The backup user holds NO docker group membership and no privilege-escalation helper; it can only ask this
broker for four exact commands against ONE container that the root-owned unit file names.

Protocol: client sends one JSON header line {"argv": [...]} then raw stdin bytes, then half-closes. Broker answers with frames
[1 byte type O|E|X][4 byte big-endian length][data]; X carries the exit code as ASCII. Denied requests never reach docker.
"""
import json
import os
import pwd
import re
import signal
import socket
import struct
import subprocess
import sys
import threading

# Exact text of REMOTE_DUMP_SH in backup-mongo.sh (a test compares them byte for byte).
DUMP_SH = ('set -eu; umask 077; cfg="/tmp/backup-mongo-$$.yaml"; trap \'rm -f "$cfg"\' EXIT; cat > "$cfg"; '
           'mongodump --config "$cfg" --archive --gzip --oplog')
MAX_HEADER = 4096
MAX_STDIN = 1024 * 1024  # stdin carries only a fixed-template script or a one-line config, never data
DENY = 126

# ---- stdin templates: the ONLY script texts the broker will feed to mongosh / mongodump inside the container. Placeholders are
# replaced by strictly-shaped JSON string literals; anything else (extra statements, other commands, other URIs) is denied.
_USERPASS = r"[A-Za-z0-9%._~-]+"
_HOSTS = r"[A-Za-z0-9._-]+:[0-9]{1,5}(?:,[A-Za-z0-9._-]+:[0-9]{1,5})*"
_URI_ADMIN = r'"mongodb://%s:%s@%s/admin\?replicaSet=[A-Za-z0-9_-]+&authSource=admin&serverSelectionTimeoutMS=8000"' % (_USERPASS, _USERPASS, _HOSTS)
_URI_ROOT = r'"mongodb://%s:%s@%s/\?replicaSet=[A-Za-z0-9_-]+&authSource=admin&serverSelectionTimeoutMS=8000"' % (_USERPASS, _USERPASS, _HOSTS)
_DB = r'"[A-Za-z0-9][A-Za-z0-9_.-]*"'
_BASE = r'"https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:/[A-Za-z0-9._~%/-]*)?"'
INVENTORY_TMPL = (
    "const c = new Mongo(@URI@);\n"
    "const r = c.getDB('admin').runCommand({listDatabases:1,nameOnly:true});\n"
    "if (r.ok !== 1) { throw new Error('listDatabases failed'); }\n"
    "print(JSON.stringify(r.databases.map(x => x.name).filter(x => x !== 'local').sort())); c.close();\n")
IMAGES_TMPL = (
    "\nconst c = new Mongo(@URI@);\nconst d = c.getDB(@DB@);\nconst base = @BASE@;\n"
    "const keyRe = /^[a-z0-9-]+\\/[a-f0-9-]+\\.webp$/;\nconst found = new Set();\nfunction scan(v, depth) {\n"
    "  if (depth > 12 || v === null || v === undefined) return;\n  if (typeof v === 'string') {\n    if (keyRe.test(v)) found.add(v);\n"
    "    let i = v.indexOf(base + '/');\n    while (i !== -1) {\n      const rest = v.slice(i + base.length + 1);\n"
    "      const m = rest.match(/^([a-z0-9-]+\\/[a-f0-9-]+\\.webp)/);\n      if (m) found.add(m[1]);\n      i = v.indexOf(base + '/', i + 1);\n    }\n"
    "  } else if (Array.isArray(v)) { v.forEach(x => scan(x, depth + 1)); }\n  else if (typeof v === 'object') { for (const k of Object.keys(v)) scan(v[k], depth + 1); }\n}\n"
    "d.getCollectionInfos({type: 'collection'}, {nameOnly: true}).forEach(ci => {\n  d.getCollection(ci.name).find({}).batchSize(500).forEach(doc => scan(doc, 0));\n});\n"
    "print(JSON.stringify(Array.from(found).sort())); c.close();\n")


def _compile(tmpl):
    pat = re.escape(tmpl)
    for ph, rx in (("@URI@", "(?:%s)" % _URI_ADMIN), ("@DB@", _DB), ("@BASE@", _BASE)):
        pat = pat.replace(re.escape(ph), rx)
    return re.compile("\\A" + pat + "\\Z")


MONGOSH_PATTERNS = (_compile(INVENTORY_TMPL), _compile(IMAGES_TMPL))
DUMP_CONFIG = re.compile(r"\Auri: (?:%s|%s)\n\Z" % (_URI_ROOT, _URI_ADMIN))


def stdin_ok(kind, data):
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    if kind == "mongosh":
        return any(p.match(text) for p in MONGOSH_PATTERNS)
    return bool(DUMP_CONFIG.match(text))


def allowed(argv, container):
    """Return (docker_args, stdin_kind|None, suppress_stdout) for an exactly-allowlisted request, else None."""
    if not isinstance(argv, list) or not argv or not all(isinstance(a, str) for a in argv):
        return None
    c = container
    if argv == ["inspect", c]:
        return argv, None, True  # inspect output holds container env (may contain secrets): only the exit code is returned
    if argv == ["exec", c, "mongodump", "--version"]:
        return argv, None, False
    if argv == ["exec", "-i", c, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"]:
        return argv, "mongosh", False
    if argv == ["exec", "-i", c, "sh", "-c", DUMP_SH]:
        return argv, "dump", False
    return None


def frame(out, kind, data):
    out.write(kind + struct.pack(">I", len(data)) + data)
    out.flush()


def peer_ok(sock, client_user):
    try:
        uid = pwd.getpwnam(client_user).pw_uid
        creds = sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
        _pid, peer_uid, _gid = struct.unpack("3i", creds)
        return peer_uid == uid
    except (KeyError, OSError):
        return False


def main():
    container = os.environ.get("BROKER_CONTAINER", "")
    client_user = os.environ.get("BROKER_CLIENT_USER", "")
    docker = os.environ.get("BROKER_DOCKER", "/usr/bin/docker")
    timeout = int(os.environ.get("BROKER_TIMEOUT_SECONDS", "28800"))
    conn = socket.socket(fileno=os.dup(0))
    rfile, wfile = conn.makefile("rb", buffering=0), conn.makefile("wb", buffering=0)

    def deny(msg):
        sys.stderr.write("broker denied: %s\n" % msg)  # journald
        frame(wfile, b"E", ("denied: %s\n" % msg).encode())
        frame(wfile, b"X", str(DENY).encode())
        sys.exit(0)

    if not container or not client_user:
        deny("broker is not configured")
    if not peer_ok(conn, client_user):
        deny("peer is not the authorised backup user")
    header = b""
    while not header.endswith(b"\n"):
        ch = rfile.read(1)
        if not ch or len(header) >= MAX_HEADER:
            deny("bad or oversized header")
        header += ch
    try:
        argv = json.loads(header.decode("utf-8")).get("argv")
    except (ValueError, AttributeError, UnicodeDecodeError):
        deny("header is not valid JSON")
    ok = allowed(argv, container)
    if ok is None:
        deny("command is not on the allowlist for this environment")
    dargs, stdin_kind, suppress = ok
    payload = b""
    if stdin_kind:
        while True:  # the whole stdin (bounded) is validated BEFORE docker is started
            block = rfile.read(65536)
            if not block:
                break
            payload += block
            if len(payload) > MAX_STDIN:
                deny("stdin is too large")
        if not stdin_ok(stdin_kind, payload):
            deny("stdin does not match the fixed template for this command")
    env = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "BROKER_VIA": "broker"}  # nothing from the client; no DOCKER_HOST/DOCKER_CONFIG
    p = subprocess.Popen([docker] + dargs, stdin=subprocess.PIPE if stdin_kind else subprocess.DEVNULL, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, env=env, start_new_session=True)
    timer = threading.Timer(timeout, lambda: os.killpg(p.pid, signal.SIGKILL))
    timer.start()
    lock = threading.Lock()

    def pump_in():
        try:
            p.stdin.write(payload)
        except (BrokenPipeError, OSError):
            pass
        finally:
            try:
                p.stdin.close()
            except Exception:
                pass

    def pump_out(stream, kind, drop):
        for block in iter(lambda: stream.read(65536), b""):
            if not drop:
                with lock:
                    frame(wfile, kind, block)

    ts = [threading.Thread(target=pump_out, args=(p.stdout, b"O", suppress)), threading.Thread(target=pump_out, args=(p.stderr, b"E", False))]
    if stdin_kind:
        ts.append(threading.Thread(target=pump_in))
    for t in ts:
        t.daemon = True
        t.start()
    rc = p.wait()
    for t in ts[:2]:
        t.join(30)
    timer.cancel()
    frame(wfile, b"X", str(128 + (-rc) if rc < 0 else rc).encode())


if __name__ == "__main__":
    main()
