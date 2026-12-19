"""Backup of operational configuration. ONLY the explicit allowlist below can enter the archive.

No environment variable can add a path. The whole archive is one OpenPGP message for the pinned public key;
the plaintext tar exists only in memory (never on disk, never in a log). The cleartext manifest lists
paths and sizes, and hashes only for NON-secret files (a hash of a secret file would help offline guessing).
"""
import io
import json
import os
import re
import stat
import tarfile

from .util import BackupError, run, sanitize, sha256_file, utc_now_iso, write_json_atomic

MAX_FILE_BYTES = 1024 * 1024

# (absolute path, is_secret, required_for_environment)
FILES = (
    ("/opt/storefront/.env.production", True, "production"),
    ("/opt/storefront-staging/.env.staging", True, "staging"),
    ("/opt/storefront/edge.env", False, None),
    ("/opt/storefront/mongo.compose.env", True, None),
    ("/opt/storefront-staging/mongo.compose.env", True, None),
    ("/opt/storefront/secrets/alert.env", True, None),
    ("/opt/storefront/secrets/backup-mongo.env", True, None),
    ("/opt/storefront-staging/secrets/backup-mongo.env", True, None),
    ("/opt/storefront/alert-hook.sh", False, None),
    ("/opt/storefront/repo/docker-compose.prod.yml", False, "production"),
    ("/opt/storefront/repo/docker-compose.staging.yml", False, "staging"),
    ("/opt/storefront/nginx/conf.d/default.conf", False, None),
    ("/etc/storefront/backup.env", False, None),
    ("/etc/storefront/backup-production.env", False, None),
    ("/etc/storefront/backup-staging.env", False, None),
    ("/etc/docker/daemon.json", False, None),
)
# Directory + strict file-name pattern (non-recursive, regular files only).
PATTERNS = (
    ("/etc/systemd/system", re.compile(r"^storefront-[A-Za-z0-9@._-]+\.(service|timer)$"), False),
    ("/etc/cron.d", re.compile(r"^storefront[A-Za-z0-9._-]*$"), False),
)
# Deliberately NOT archived: TLS private keys (re-issuable), rclone.conf (remote credentials must not live inside the
# backup they protect), the GnuPG recovery key (must never be on the host), and any file not listed above.


def allowlist(root):
    items = []
    for path, secret, req in FILES:
        items.append((path, os.path.join(root, path.lstrip("/")), secret, req))
    for d, rx, secret in PATTERNS:
        real = os.path.join(root, d.lstrip("/"))
        if os.path.isdir(real) and not os.path.islink(real):
            for name in sorted(os.listdir(real)):
                if rx.match(name):
                    items.append((d + "/" + name, os.path.join(real, name), secret, None))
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


def build(cfg, paths, bid, root="/"):
    env = cfg["BACKUP_ENVIRONMENT"]
    fpr = check_recipient(cfg)
    entries, problems, buf = [], [], io.BytesIO()
    index = []
    with tarfile.open(fileobj=buf, mode="w") as tar:
        for logical, real, secret, req in allowlist(root):
            ent = {"path": logical, "secret": secret}
            try:
                st = os.lstat(real)
            except FileNotFoundError:
                ent["state"] = "absent"
                if req == env:
                    problems.append("required file is missing: %s" % logical)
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
                if req == env or secret:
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
        idx = json.dumps({"backup_id": bid, "files": index}, indent=2).encode()
        ti = tarfile.TarInfo(name="INDEX.json")
        ti.size, ti.mode = len(idx), 0o600
        tar.addfile(ti, io.BytesIO(idx))
    if problems:
        raise BackupError("config backup refused: " + "; ".join(problems)[:300])
    if not index:
        raise BackupError("config backup refused: no allowlisted file was archived")
    cdir = os.path.join(paths.config_dir, bid)
    os.makedirs(cdir, mode=0o700, exist_ok=True)
    out_path = os.path.join(cdir, "config.tar.gpg")
    rc, _, err = _gpg(cfg, ["--yes", "-z", "0", "--trust-model", "always", "--no-auto-key-locate", "--no-auto-key-retrieve",
                           "--no-default-recipient", "--encrypt", "--recipient", fpr, "--output", out_path + ".partial"],
                      input_bytes=buf.getvalue())
    buf.close()
    if rc != 0 or not os.path.exists(out_path + ".partial") or os.path.getsize(out_path + ".partial") == 0:
        raise BackupError("config encryption failed: %s" % sanitize(err.decode("utf-8", "replace")))
    os.chmod(out_path + ".partial", 0o600)
    os.replace(out_path + ".partial", out_path)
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
