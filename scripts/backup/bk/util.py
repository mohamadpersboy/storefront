"""Shared helpers: logging with redaction, atomic JSON, hashing, bounded subprocesses."""
import datetime
import hashlib
import json
import os
import re
import signal
import subprocess
import sys

LOCK_FDS = ()  # fds that every child must inherit so the execution lock outlives a killed parent
LEVELS = {"error": 0, "warn": 1, "info": 2, "debug": 3}
_level = 2
_redact = set()


class BackupError(Exception):
    """Expected, reportable failure (message must already be free of secrets)."""


def set_log_level(name):
    global _level
    _level = LEVELS.get(name, 2)


def add_redaction(value):
    if value and len(value) >= 4:
        _redact.add(value)


def sanitize(text, limit=300):
    text = str(text)
    for v in _redact:
        text = text.replace(v, "***")
    text = re.sub(r"(mongodb(?:\+srv)?://)[^/@\s]*@", r"\1***@", text)
    text = re.sub(r"(?i)(access[_-]?key|secret[_-]?key|token|password|authorization)(\s*[=:]\s*)\S+", r"\1\2***", text)
    text = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", " ", text)
    return text[:limit]


def log(level, msg):
    if LEVELS[level] <= _level:
        sys.stderr.write("%s [%s] %s\n" % (utc_now_iso(), level.upper(), sanitize(msg, 1000)))
        sys.stderr.flush()


def utc_now():
    return datetime.datetime.now(datetime.timezone.utc)


def utc_now_iso():
    return utc_now().strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(value):
    return datetime.datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.timezone.utc)


def write_json_atomic(path, doc):
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    tmp = "%s.tmp.%d" % (path, os.getpid())
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(doc, f, indent=2, sort_keys=True)
        f.write("\n")
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def read_json(path, default=None):
    try:
        with open(path) as f:
            return json.load(f)
    except FileNotFoundError:
        return default
    except (ValueError, OSError) as exc:
        raise BackupError("cannot read %s: %s" % (os.path.basename(path), sanitize(exc)))


def append_jsonl(path, doc):
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
    with os.fdopen(fd, "a") as f:
        f.write(json.dumps(doc, sort_keys=True) + "\n")
        f.flush()
        os.fsync(f.fileno())


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def run(cmd, timeout, input_bytes=None, env=None, stdout=subprocess.PIPE):
    """Run a command in its own process group; kill the whole group on timeout. Returns (rc, out, err)."""
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE if input_bytes is not None else subprocess.DEVNULL,
                         stdout=stdout, stderr=subprocess.PIPE, env=env, start_new_session=True, pass_fds=LOCK_FDS)
    try:
        out, err = p.communicate(input=input_bytes, timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        p.communicate()
        raise BackupError("command timed out after %ss: %s" % (timeout, os.path.basename(cmd[0])))
    return p.returncode, out, err


def stream_sha256(cmd, timeout, env=None):
    """Run cmd, hash its stdout without storing it. Returns (rc, sha256hex, size, stderr)."""
    p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         env=env, start_new_session=True, pass_fds=LOCK_FDS)
    h = hashlib.sha256()
    size = 0
    import threading
    err_chunks = []
    t = threading.Thread(target=lambda: err_chunks.append(p.stderr.read()))
    t.daemon = True
    t.start()
    timer = threading.Timer(timeout, lambda: _kill_group(p.pid))
    timer.start()
    try:
        for block in iter(lambda: p.stdout.read(1 << 20), b""):
            h.update(block)
            size += len(block)
        rc = p.wait()
    finally:
        timer.cancel()
    t.join(5)
    return rc, h.hexdigest(), size, (err_chunks[0] if err_chunks else b"")


def _kill_group(pid):
    try:
        os.killpg(pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
