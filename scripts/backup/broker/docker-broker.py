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
import time
from urllib.parse import urlsplit

# Exact text of REMOTE_DUMP_SH in backup-mongo.sh (a test compares them byte for byte).
DUMP_SH = ('set -eu; umask 077; cfg="/tmp/backup-mongo-$$.yaml"; trap \'rm -f "$cfg"\' EXIT; cat > "$cfg"; '
           'mongodump --config "$cfg" --archive --gzip --oplog')
MAX_HEADER = 4096
HEADER_TIMEOUT = 5          # seconds, absolute, for the header line
REQUEST_DEADLINE = 30       # seconds, absolute, for header + stdin together
SEND_TIMEOUT = 60           # seconds a client may stall while we send output
MAX_STDIN = 1024 * 1024  # stdin carries only a fixed-template script or a one-line config, never data
DENY = 126

# ---- stdin templates: the ONLY script texts the broker will feed to mongosh / mongodump inside the container. Placeholders are
# replaced by strictly-shaped JSON string literals; anything else (extra statements, other commands, other URIs) is denied.
_LIT = r'"[^"\\\x00-\x1f\x7f-\uffff]*"'   # any plain JSON string literal; its CONTENT is judged by uri_ok(), not by regex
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
    "d.getCollectionInfos({type: 'collection'}, {nameOnly: true}).forEach(ci => {\n  d.getCollection(ci.name).find(ci.name === 'reviews' ? {deletedAt: null} : {}).batchSize(500).forEach(doc => scan(doc, 0));\n});\n"
    "print(JSON.stringify(Array.from(found).sort())); c.close();\n")


def _compile(tmpl):
    pat = re.escape(tmpl)
    for ph, rx in (("@URI@", "(?P<uri>%s)" % _LIT), ("@DB@", _DB), ("@BASE@", _BASE)):
        pat = pat.replace(re.escape(ph), rx)
    return re.compile("\\A" + pat + "\\Z")


MONGOSH_PATTERNS = (_compile(INVENTORY_TMPL), _compile(IMAGES_TMPL))
DUMP_CONFIG = re.compile(r"\Auri: (?P<uri>%s)\n\Z" % _LIT)

_PCT = r"(?:[A-Za-z0-9._~-]|%[0-9A-F]{2})+"
_USERINFO = re.compile(r"\A%s:%s\Z" % (_PCT, _PCT))
_HOSTPORT = re.compile(r"\A[A-Za-z0-9._-]+:[0-9]{1,5}\Z")
_RS = re.compile(r"\A[A-Za-z0-9_-]+\Z")


def parse_hosts(text):
    """Configured allowlist -> frozenset of 'host:port'. Strict: no duplicates, canonical ports."""
    items = text.split(",") if text else []
    if not items or len(set(items)) != len(items):
        return None
    for it in items:
        if not _HOSTPORT.match(it) or str(int(it.rsplit(":", 1)[1])) != it.rsplit(":", 1)[1] or not 1 <= int(it.rsplit(":", 1)[1]) <= 65535:
            return None
    return frozenset(items)


def uri_ok(uri, hosts, rs, paths=("/admin",)):
    """Parse the URI with a real parser and require an exact match with the destination named by the root-owned unit.
    Nothing about host, port, database path, auth source or options is taken on trust from the client."""
    if not isinstance(uri, str) or not uri.isascii() or any(c in uri for c in ' \t\r\n"\\') or not hosts or not rs:
        return False
    try:
        sp = urlsplit(uri)
    except ValueError:
        return False
    # urlsplit() lower-cases the scheme, so the RAW text is checked too (no case-insensitive scheme ambiguity)
    if not uri.startswith("mongodb://") or sp.scheme != "mongodb" or sp.fragment or "#" in uri or sp.path not in paths:
        return False
    if sp.netloc.count("@") != 1:
        return False
    userinfo, hostpart = sp.netloc.split("@")
    if not _USERINFO.match(userinfo):
        return False
    given = hostpart.split(",")
    if not all(_HOSTPORT.match(h) for h in given):  # independent of how the allowlist was built
        return False
    if len(set(given)) != len(given) or frozenset(given) != hosts:
        return False
    if sp.query.count("?") or not sp.query:
        return False
    pairs = [p.split("=") for p in sp.query.split("&")]
    if any(len(p) != 2 or not p[0] or not p[1] for p in pairs):
        return False
    keys = [p[0] for p in pairs]
    if len(set(keys)) != len(keys) or set(keys) != {"replicaSet", "authSource", "serverSelectionTimeoutMS"}:
        return False
    q = dict(pairs)
    return q["replicaSet"] == rs and _RS.match(rs) is not None and q["authSource"] == "admin" and q["serverSelectionTimeoutMS"] == "8000"


def stdin_ok(kind, data, hosts, rs):
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    if kind == "mongosh":
        pats, paths = MONGOSH_PATTERNS, ("/admin",)
    else:
        pats, paths = (DUMP_CONFIG,), ("/", "/admin")
    for p in pats:
        m = p.match(text)
        if m:
            try:
                uri = json.loads(m.group("uri"))
            except ValueError:
                return False
            return uri_ok(uri, hosts, rs, paths)
    return False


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


class RequestRejected(Exception):
    pass


def _int_env(name, default, lo, hi):
    try:
        v = int(os.environ.get(name, default))
    except ValueError:
        return default
    return max(lo, min(hi, v))


def read_request(conn, header_timeout, deadline_s, want_stdin_for):
    """Absolute deadlines: a client that trickles bytes cannot extend them. Returns (argv, stdin_bytes)."""
    start = time.monotonic()
    t_header, t_all = start + header_timeout, start + deadline_s

    def recv(limit_t, n):
        rem = limit_t - time.monotonic()
        if rem <= 0:
            raise RequestRejected("request timed out")
        conn.settimeout(rem)
        try:
            return conn.recv(n)
        except socket.timeout:
            raise RequestRejected("request timed out")
        except OSError:
            raise RequestRejected("connection error")

    buf = b""
    while b"\n" not in buf:
        if len(buf) > MAX_HEADER:
            raise RequestRejected("header too large")
        chunk = recv(min(t_header, t_all), 4096)
        if not chunk:
            raise RequestRejected("incomplete header")
        buf += chunk
    line, rest = buf.split(b"\n", 1)
    if len(line) > MAX_HEADER:
        raise RequestRejected("header too large")
    try:
        argv = json.loads(line.decode("utf-8")).get("argv")
    except (ValueError, AttributeError, UnicodeDecodeError):
        raise RequestRejected("header is not valid JSON")
    kind = want_stdin_for(argv)
    payload = rest
    if kind:
        while True:
            if len(payload) > MAX_STDIN:
                raise RequestRejected("stdin is too large")
            chunk = recv(t_all, 65536)
            if not chunk:
                break
            payload += chunk
    return argv, payload


def frame_bytes(kind, data):
    return kind + struct.pack(">I", len(data)) + data


def peer_ok(sock, client_user):
    try:
        uid = pwd.getpwnam(client_user).pw_uid
        creds = sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
        _pid, peer_uid, _gid = struct.unpack("3i", creds)
        return peer_uid == uid
    except (KeyError, OSError):
        return False


def _deny(conn, msg):
    try:
        conn.settimeout(2)
        conn.sendall(frame_bytes(b"E", ("denied: %s\n" % msg).encode()) + frame_bytes(b"X", str(DENY).encode()))
    except OSError:
        pass
    try:
        conn.close()
    except OSError:
        pass


def handle_connection(conn):
    """Validate and execute one request on an already accepted client socket."""
    container = os.environ.get("BROKER_CONTAINER", "")
    client_user = os.environ.get("BROKER_CLIENT_USER", "")
    hosts = parse_hosts(os.environ.get("BROKER_MONGO_HOSTS", ""))
    rs = os.environ.get("BROKER_MONGO_RS", "")
    docker = os.environ.get("BROKER_DOCKER", "/usr/bin/docker")
    exec_timeout = _int_env("BROKER_TIMEOUT_SECONDS", 28800, 1, 172800)
    header_timeout = _int_env("BROKER_HEADER_TIMEOUT_SECONDS", HEADER_TIMEOUT, 1, 60)
    deadline_s = _int_env("BROKER_REQUEST_DEADLINE_SECONDS", REQUEST_DEADLINE, 1, 300)
    send_timeout = _int_env("BROKER_SEND_TIMEOUT_SECONDS", SEND_TIMEOUT, 1, 600)

    def deny(msg):
        sys.stderr.write("broker denied: %s\n" % msg)
        _deny(conn, msg)
        raise RequestRejected(msg)

    if not container or not client_user or hosts is None or not _RS.match(rs):
        deny("broker is not configured")
    if not peer_ok(conn, client_user):
        deny("peer is not the authorised backup user")
    holder = {}

    def want(argv):
        ok = allowed(argv, container)
        holder["ok"] = ok
        if ok is None:
            raise RequestRejected("command is not on the allowlist for this environment")
        return ok[1]

    try:
        argv, payload = read_request(conn, header_timeout, deadline_s, want)
    except RequestRejected as exc:
        deny(str(exc))
    dargs, stdin_kind, suppress = holder["ok"]
    if stdin_kind and not stdin_ok(stdin_kind, payload, hosts, rs):
        deny("stdin does not match the fixed template or the allowed MongoDB destination")
    env = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "BROKER_VIA": "broker",
           "DOCKER_HOST": "unix:///var/run/docker.sock", "DOCKER_CONTEXT": "default",
           "DOCKER_CONFIG": "/nonexistent-docker-config", "HOME": "/nonexistent"}
    try:
        p = subprocess.Popen([docker] + dargs, stdin=subprocess.PIPE if stdin_kind else subprocess.DEVNULL,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env, start_new_session=True)
    except OSError as exc:
        _deny(conn, "docker could not be started: %s" % exc.strerror)
        return
    killed = threading.Event()

    def kill():
        killed.set()
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass

    timer = threading.Timer(exec_timeout, kill)
    timer.start()
    conn.settimeout(send_timeout)
    lock = threading.Lock()

    def send(data):
        with lock:
            try:
                conn.sendall(data)
            except OSError:
                kill()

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
                send(frame_bytes(kind, block))

    ts = [threading.Thread(target=pump_out, args=(p.stdout, b"O", suppress)),
          threading.Thread(target=pump_out, args=(p.stderr, b"E", False))]
    if stdin_kind:
        ts.append(threading.Thread(target=pump_in))
    for t in ts:
        t.daemon = True
        t.start()
    rc = p.wait()
    for t in ts[:2]:
        t.join(30)
    timer.cancel()
    send(frame_bytes(b"X", str(128 + (-rc) if rc < 0 else rc).encode()))
    try:
        conn.close()
    except OSError:
        pass


def _activated_listener():
    """Take the single AF_UNIX listening socket passed by systemd (Accept=no)."""
    try:
        listen_pid = int(os.environ.get("LISTEN_PID", "0"))
        listen_fds = int(os.environ.get("LISTEN_FDS", "0"))
    except ValueError:
        raise RuntimeError("invalid systemd socket activation metadata")
    if listen_pid != os.getpid() or listen_fds != 1:
        raise RuntimeError("expected exactly one systemd-activated listening socket")
    listener = socket.socket(fileno=3)
    if listener.family != socket.AF_UNIX or listener.getsockopt(socket.SOL_SOCKET, socket.SO_ACCEPTCONN) != 1:
        listener.close()
        raise RuntimeError("systemd did not pass an AF_UNIX listening socket")
    listener.settimeout(1.0)
    return listener


def serve_forever():
    listener = _activated_listener()
    max_connections = _int_env("BROKER_MAX_CONNECTIONS", 4, 1, 32)
    rate = float(_int_env("BROKER_RATE_PER_SECOND", 32, 1, 1000))
    burst = float(_int_env("BROKER_RATE_BURST", 64, 1, 2000))
    slots = threading.BoundedSemaphore(max_connections)
    stopping = threading.Event()
    bucket = burst
    last = time.monotonic()
    bucket_lock = threading.Lock()

    def stop(_signum, _frame):
        stopping.set()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)

    def take_rate_token():
        nonlocal bucket, last
        with bucket_lock:
            now = time.monotonic()
            bucket = min(burst, bucket + (now - last) * rate)
            last = now
            if bucket < 1:
                return False
            bucket -= 1
            return True

    def worker(conn):
        try:
            handle_connection(conn)
        except RequestRejected:
            pass
        except BaseException as exc:
            sys.stderr.write("broker internal error: %s\n" % type(exc).__name__)
            _deny(conn, "internal broker error")
        finally:
            try:
                conn.close()
            except OSError:
                pass
            slots.release()

    try:
        while not stopping.is_set():
            try:
                conn, _addr = listener.accept()
            except socket.timeout:
                continue
            except OSError:
                if stopping.is_set():
                    break
                raise
            if not take_rate_token():
                _deny(conn, "broker connection rate limit exceeded")
                continue
            if not slots.acquire(False):
                _deny(conn, "broker is at its concurrent connection limit")
                continue
            t = threading.Thread(target=worker, args=(conn,), daemon=True)
            try:
                t.start()
            except RuntimeError:
                slots.release()
                _deny(conn, "broker worker could not be started")
    finally:
        try:
            listener.close()
        except OSError:
            pass


def main():
    # systemd Accept=no is the only production mode. The connected-stdin fallback is
    # retained for isolated socketpair tests and cannot create or listen on a socket.
    if os.environ.get("LISTEN_PID") or os.environ.get("LISTEN_FDS"):
        serve_forever()
        return
    try:
        conn = socket.socket(fileno=os.dup(0))
        if conn.getsockopt(socket.SOL_SOCKET, socket.SO_TYPE) != socket.SOCK_STREAM:
            raise RuntimeError("stdin is not a connected stream socket")
        try:
            handle_connection(conn)
        except RequestRejected:
            return
    except OSError as exc:
        raise RuntimeError("broker must be started by systemd socket activation: %s" % exc)


if __name__ == "__main__":
    main()
