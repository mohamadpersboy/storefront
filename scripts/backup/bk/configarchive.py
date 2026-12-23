"""Backup of operational configuration. ONLY the explicit allowlist below can enter the archive.

No environment variable can add a path. The whole archive is one OpenPGP message for the pinned public key;
the plaintext tar exists only in memory (never on disk, never in a log). The cleartext manifest lists
paths and sizes, and hashes only for NON-secret files (a hash of a secret file would help offline guessing).
"""
import io
import json
import os
import re
import shutil
import stat
import tarfile
import tempfile

from .util import BackupError, parse_iso, run, sanitize, sha256_file, utc_now, utc_now_iso, write_json_atomic

MAX_FILE_BYTES = 1024 * 1024

SEALED_MAX_AGE_SECONDS = 6 * 3600

# (absolute path, is_secret, environment (None = both), required)
FILES = (
    ("/opt/storefront/.env.production", True, "production", True),
    ("/opt/storefront/mongo.compose.env", True, "production", False),
    ("/opt/storefront/secrets/mongo.secrets.env", True, "production", True),
    ("/opt/storefront/secrets/mongo-keyfile", True, "production", True),
    ("/opt/storefront/secrets/alert.env", True, "production", False),
    ("/etc/storefront/credentials/backup-mongo-production.env", True, "production", False),
    ("/etc/storefront/production/backup.env", False, "production", False),
    ("/etc/storefront/production/backup-production.env", False, "production", False),
    ("/opt/storefront/alert-hook.sh", False, "production", False),
    ("/opt/storefront/backup-alert-hook-production.sh", False, "production", False),
    ("/opt/storefront/state/current", False, "production", False),
    ("/opt/storefront/repo/docker-compose.prod.yml", False, "production", True),
    ("/opt/storefront/repo/docker-compose.mongo.yml", False, "production", False),
    ("/opt/storefront-staging/.env.staging", True, "staging", True),
    ("/opt/storefront-staging/mongo.compose.env", True, "staging", False),
    ("/opt/storefront-staging/secrets/mongo.secrets.env", True, "staging", False),
    ("/etc/storefront/credentials/backup-mongo-staging.env", True, "staging", False),
    ("/etc/storefront/staging/backup.env", False, "staging", False),
    ("/etc/storefront/staging/backup-staging.env", False, "staging", False),
    ("/opt/storefront/repo/docker-compose.staging.yml", False, "staging", True),
    ("/opt/storefront/edge.env", False, None, False),
    ("/etc/docker/daemon.json", False, None, False),
)
# Directory + strict file-name pattern (non-recursive, regular files only).
PATTERNS = (
    ("/opt/storefront/nginx/conf.d", re.compile(r"^[a-z-]+\.conf$"), False),
    ("/etc/systemd/system", re.compile(r"^storefront-[A-Za-z0-9@._-]+\.(service|timer|socket)$"), False),
    ("/etc/cron.d", re.compile(r"^storefront[A-Za-z0-9._-]*$"), False),
)
# Deliberately NOT archived: TLS private keys (re-issuable), rclone.conf (remote credentials must not live inside the
# backup they protect), the GnuPG recovery key (must never be on the host), and any file not listed above.


def allowlist(root, env_name):
    items = []
    for path, secret, scope, required in FILES:
        if scope in (None, env_name):
            items.append((path, os.path.join(root, path.lstrip("/")), secret, required))
    for d, rx, secret in PATTERNS:
        real = os.path.join(root, d.lstrip("/"))
        if os.path.isdir(real) and not os.path.islink(real):
            for name in sorted(os.listdir(real)):
                if rx.match(name):
                    items.append((d + "/" + name, os.path.join(real, name), secret, False))
    return items


def _gpg(cfg, args, input_bytes=None, timeout=300):
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "GNUPGHOME": cfg["GNUPGHOME"], "HOME": os.environ.get("HOME", "")}
    return run(["gpg", "--no-options", "--batch", "--no-tty", "--no-autostart"] + args, timeout, input_bytes=input_bytes, env=env)


def check_keyring_has_no_private_keys(home):
    """Same proof as backup-mongo.sh: gpg --no-autostart cannot see agent-held keys, so the files are inspected too."""
    if not home or not os.path.isdir(home) or os.path.islink(home):
        raise BackupError("GnuPG home is missing or unsafe; cannot prove the absence of private keys")
    st = os.stat(home)
    if st.st_uid != os.getuid() or st.st_mode & 0o077:
        raise BackupError("GnuPG home must be owned by the service user with no group/other access")
    pk = os.path.join(home, "private-keys-v1.d")
    if os.path.lexists(pk):
        if os.path.islink(pk) or not os.path.isdir(pk):
            raise BackupError("private-keys-v1.d is not a plain directory; cannot prove the absence of private keys")
        try:
            if os.listdir(pk):
                raise BackupError("private key material exists in the GnuPG home; keep private keys off the backup host")
        except OSError:
            raise BackupError("private-keys-v1.d is unreadable; cannot prove the absence of private keys")
    if os.path.exists(os.path.join(home, "secring.gpg")):
        raise BackupError("legacy secret keyring exists in the GnuPG home")


def check_recipient(cfg):
    check_keyring_has_no_private_keys(cfg["GNUPGHOME"])
    fpr = cfg["BACKUP_GPG_FINGERPRINT"].upper()
    rc, out, _ = _gpg(cfg, ["--with-colons", "--fixed-list-mode", "--fingerprint", "--list-keys", fpr])
    if rc != 0:
        raise BackupError("GPG public key not found for the expected fingerprint")
    lines = [l.split(":") for l in out.decode().splitlines() if l]
    pub = next((l for l in lines if l[0] == "pub"), None)
    first_fpr = next((l[9] for l in lines if l[0] == "fpr"), None)
    if pub is None or first_fpr != fpr or pub[1] in set("idren") or "D" in pub[11]:
        raise BackupError("GPG key is not the pinned, usable primary key")
    rc, out, _ = _gpg(cfg, ["--with-colons", "--list-secret-keys"])
    if rc != 0 or any(l.startswith(("sec", "ssb")) for l in out.decode().splitlines()):
        raise BackupError("a private key is present in the host keyring (or cannot be ruled out)")
    return fpr


def collect(env, label, root="/"):
    """Return (plaintext tar bytes, manifest entries). The plaintext lives only in memory."""
    entries, problems, buf = [], [], io.BytesIO()
    index = []
    with tarfile.open(fileobj=buf, mode="w") as tar:
        for logical, real, secret, req in allowlist(root, env):
            ent = {"path": logical, "secret": secret}
            try:
                st = os.lstat(real)
            except FileNotFoundError:
                ent["state"] = "absent"
                if req:
                    problems.append("required file is missing: %s" % logical)
                entries.append(ent)
                continue
            except PermissionError:
                ent["state"] = "unreadable"
                if req or secret:
                    problems.append("not readable by the backup user: %s" % logical)
                entries.append(ent)
                continue
            if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
                ent["state"] = "refused-not-regular"
                problems.append("refused (symlink or not a regular file): %s" % logical)
                entries.append(ent)
                continue
            if st.st_size > MAX_FILE_BYTES:
                ent["state"] = "refused-too-large"
                problems.append("refused (larger than 1 MiB): %s" % logical)
                entries.append(ent)
                continue
            try:
                with open(real, "rb") as fh:
                    data = fh.read()
            except PermissionError:
                ent["state"] = "unreadable"
                if req or secret:
                    problems.append("not readable by the backup user: %s" % logical)
                entries.append(ent)
                continue
            digest = __import__("hashlib").sha256(data).hexdigest()
            ti = tarfile.TarInfo(name=logical.lstrip("/"))
            ti.size, ti.mode, ti.mtime = len(data), st.st_mode & 0o777, int(st.st_mtime)
            tar.addfile(ti, io.BytesIO(data))
            index.append({"path": logical, "size": len(data), "sha256": digest, "mode": oct(st.st_mode & 0o777)})
            ent.update({"state": "archived", "size_bytes": len(data)})
            if not secret:
                ent["sha256"] = digest
            entries.append(ent)
        idx = json.dumps({"label": label, "files": index}, indent=2).encode()
        ti = tarfile.TarInfo(name="INDEX.json")
        ti.size, ti.mode = len(idx), 0o600
        tar.addfile(ti, io.BytesIO(idx))
    if problems:
        raise BackupError("config backup refused: " + "; ".join(problems)[:300])
    if not index:
        raise BackupError("config backup refused: no allowlisted file was archived")
    return buf.getvalue(), entries


def encrypt(cfg, fpr, data, out_path):
    rc, _, err = _gpg(cfg, ["--yes", "-z", "0", "--trust-model", "always", "--no-auto-key-locate", "--no-auto-key-retrieve",
                           "--no-default-recipient", "--encrypt", "--recipient", fpr, "--output", out_path + ".partial"],
                      input_bytes=data)
    if rc != 0 or not os.path.exists(out_path + ".partial") or os.path.getsize(out_path + ".partial") == 0:
        raise BackupError("config encryption failed: %s" % sanitize(err.decode("utf-8", "replace")))
    os.chmod(out_path + ".partial", 0o600)
    os.replace(out_path + ".partial", out_path)


def seal(cfg, out_dir, public_key, root="/"):
    """Runs in a separate root unit WITHOUT network: read the allowlist, encrypt, hand over ciphertext only.
    The networked backup service never gets access to a plaintext secret file."""
    st = os.lstat(out_dir)
    if not stat.S_ISDIR(st.st_mode) or st.st_uid != os.getuid() or st.st_mode & 0o022:
        raise BackupError("seal directory must be owned by the sealing user and not writable by others")
    gpg_out, doc_out = os.path.join(out_dir, "config.tar.gpg"), os.path.join(out_dir, "sealed.json")
    for p in (doc_out, gpg_out):  # a failed run must never leave an old package that looks current
        if os.path.lexists(p):
            os.unlink(p)
    with tempfile.TemporaryDirectory(prefix="seal-gpg-") as home:
        own = dict(cfg, GNUPGHOME=home)
        rc, _, err = _gpg(own, ["--import", public_key])
        if rc != 0:
            raise BackupError("public key import failed: %s" % sanitize(err.decode("utf-8", "replace"), 120))
        fpr = check_recipient(own)
        now = utc_now_iso()
        data, entries = collect(cfg["BACKUP_ENVIRONMENT"], now, root)
        encrypt(own, fpr, data, gpg_out)
    write_json_atomic(doc_out, {"schema_version": 1, "environment": cfg["BACKUP_ENVIRONMENT"], "created_at_utc": now,
                                "recipient_fingerprint": fpr, "files": entries, "sha256": sha256_file(gpg_out)})
    os.chmod(gpg_out, 0o640)
    os.chmod(doc_out, 0o640)
    return sum(1 for e in entries if e["state"] == "archived")


def take_sealed(cfg, out_path):
    """Copy the ciphertext made by seal(). Returns (fingerprint, entries)."""
    src = cfg["BACKUP_CONFIG_SEALED_DIR"]
    gpg_in, doc_in = os.path.join(src, "config.tar.gpg"), os.path.join(src, "sealed.json")
    for p in (gpg_in, doc_in):
        try:
            st = os.lstat(p)
        except OSError:
            raise BackupError("no sealed config package; check the config-seal service")
        if not stat.S_ISREG(st.st_mode) or st.st_uid not in (0, os.getuid()) or st.st_mode & 0o022:
            raise BackupError("sealed config package has an unsafe owner or mode")
    with open(doc_in) as f:
        doc = json.load(f)
    fpr = cfg["BACKUP_GPG_FINGERPRINT"].upper()
    if doc.get("environment") != cfg["BACKUP_ENVIRONMENT"] or doc.get("recipient_fingerprint") != fpr:
        raise BackupError("sealed config package belongs to another environment or key")
    if (utc_now() - parse_iso(doc["created_at_utc"])).total_seconds() > SEALED_MAX_AGE_SECONDS:
        raise BackupError("sealed config package is too old")
    shutil.copyfile(gpg_in, out_path)
    os.chmod(out_path, 0o600)
    if sha256_file(out_path) != doc["sha256"]:
        raise BackupError("sealed config package checksum mismatch")
    return fpr, doc["files"]


def build(cfg, paths, bid, root="/"):
    env = cfg["BACKUP_ENVIRONMENT"]
    cdir = os.path.join(paths.config_dir, bid)
    out_path = os.path.join(cdir, "config.tar.gpg")
    if cfg["BACKUP_CONFIG_SEALED_DIR"]:
        os.makedirs(cdir, mode=0o700, exist_ok=True)
        fpr, entries = take_sealed(cfg, out_path)
    else:
        fpr = check_recipient(cfg)
        data, entries = collect(env, bid, root)
        os.makedirs(cdir, mode=0o700, exist_ok=True)
        encrypt(cfg, fpr, data, out_path)
    manifest = {"schema_version": 1, "backup_id": bid, "environment": env, "created_at_utc": utc_now_iso(),
                "encryption": {"format": "OpenPGP", "recipient_fingerprint": fpr}, "files": entries,
                "artifact": {"file": "config.tar.gpg", "size_bytes": os.path.getsize(out_path), "sha256": sha256_file(out_path)}}
    write_json_atomic(os.path.join(cdir, "config-manifest.json"), manifest)
    with open(os.path.join(cdir, "SHA256SUMS"), "w") as f:
        for n in ("config.tar.gpg", "config-manifest.json"):
            f.write("%s  %s\n" % (sha256_file(os.path.join(cdir, n)), n))
    os.chmod(os.path.join(cdir, "SHA256SUMS"), 0o600)
    return cdir


def verify_local(cdir):
    sums = {}
    with open(os.path.join(cdir, "SHA256SUMS")) as f:
        for line in f:
            h, n = line.split()
            sums[n.lstrip("*")] = h
    if set(sums) != {"config.tar.gpg", "config-manifest.json"}:
        raise BackupError("config SHA256SUMS does not cover the expected files")
    for n, h in sums.items():
        if sha256_file(os.path.join(cdir, n)) != h:
            raise BackupError("config artifact checksum mismatch: %s" % n)
