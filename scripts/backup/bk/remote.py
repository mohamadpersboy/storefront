"""rclone wrapper for the two external destinations. No `sync`, no bulk delete: only single-file copy/verify/delete.

Credentials are NEVER on the command line: rclone reads RCLONE_CONFIG (path) from the environment.
Request-rate limits (ParsPack documents 300 requests/minute) are enforced with --tpslimit.
"""
import json
import os
import re

from .util import BackupError, run, sanitize, stream_sha256

HEX64 = re.compile(r"^[0-9a-f]{64}$")


class Remote:
    def __init__(self, cfg, dest, root=None):
        self.dest, self.cfg = dest, cfg
        self.env_name = cfg["BACKUP_ENVIRONMENT"]
        self.timeout = int(cfg["BACKUP_UPLOAD_TIMEOUT_SECONDS"])
        self.conc = cfg["BACKUP_UPLOAD_CONCURRENCY"]
        self.verify_mode = cfg["BACKUP_REMOTE_VERIFY_MODE"]
        if dest == "parspack_cloud_storage":
            self.remote = cfg["PARSPACK_REMOTE"]
            self.root = "%s/%s/%s" % (cfg["PARSPACK_BUCKET"], cfg["PARSPACK_PREFIX"], self.env_name)
            self.tps = max(1, int(cfg["PARSPACK_MAX_REQUESTS_PER_MINUTE"]) // 60)
            self.extra = []
        elif dest == "google_drive":
            self.remote = cfg["GDRIVE_REMOTE"]
            self.root = "%s/%s" % (cfg["GDRIVE_PREFIX"], self.env_name)
            self.tps = 4
            self.extra = ["--drive-root-folder-id", cfg["GDRIVE_ROOT_FOLDER_ID"]]
        else:
            raise BackupError("unknown destination")
        if root is not None:
            self.root = root
        self.env = dict(os.environ)
        self.env["RCLONE_CONFIG"] = cfg["RCLONE_CONFIG"]

    def spec(self, rel=""):
        path = self.root + ("/" + rel if rel else "")
        return "%s:%s" % (self.remote, path)

    def _flags(self):
        return ["--tpslimit", str(self.tps), "--tpslimit-burst", "1", "--transfers", self.conc, "--checkers", self.conc,
                "--retries", "1", "--low-level-retries", "3", "--contimeout", "30s", "--timeout", "60s"] + self.extra

    def _rc(self, args, timeout=None):
        rc, out, err = run(["rclone"] + args + self._flags(), timeout or self.timeout, env=self.env)
        return rc, out, sanitize(err.decode("utf-8", "replace"), 300)

    # ---------------------------------------------------------------- operations
    def preflight(self):
        spec = "%s:%s" % (self.remote, self.cfg["PARSPACK_BUCKET"] if self.dest == "parspack_cloud_storage" else "")
        rc, _, err = self._rc(["lsf", spec, "--max-depth", "1"], 120)
        if rc != 0:
            raise BackupError("%s is not reachable or not authorised: %s" % (self.dest, err))

    def list_dir(self, rel):
        """name -> size for files directly inside rel. A missing directory is an empty listing."""
        rc, out, err = self._rc(["lsjson", self.spec(rel), "--files-only"], 300)
        if rc == 3 or (rc != 0 and "directory not found" in err.lower()):
            return {}
        if rc != 0:
            raise BackupError("listing failed at %s: %s" % (self.dest, err))
        try:
            return {e["Path"]: int(e["Size"]) for e in json.loads(out.decode() or "[]")}
        except (ValueError, KeyError) as exc:
            raise BackupError("unreadable listing from %s: %s" % (self.dest, sanitize(exc)))

    def upload_file(self, local, rel):
        # --immutable: an existing remote file is never overwritten (append-only behaviour, idempotent re-run).
        rc, _, err = self._rc(["copyto", local, self.spec(rel), "--immutable"])
        if rc != 0:
            raise BackupError("upload failed at %s: %s" % (self.dest, err))

    def delete_file(self, rel):
        rc, _, err = self._rc(["deletefile", self.spec(rel)], 300)
        if rc != 0:
            raise BackupError("delete failed at %s: %s" % (self.dest, err))

    def move_file(self, rel_from, rel_to):
        rc, _, err = self._rc(["moveto", self.spec(rel_from), self.spec(rel_to), "--immutable"], 300)
        if rc != 0:
            raise BackupError("move failed at %s: %s" % (self.dest, err))

    def remote_hash(self, rel):
        rc, out, _ = self._rc(["hashsum", "sha256", self.spec(rel)], 300)
        if rc != 0:
            return None
        m = re.match(r"^([0-9a-fA-F]{64})\s", out.decode("utf-8", "replace"))
        return m.group(1).lower() if m else None

    def download_hash(self, rel):
        rc, digest, size, err = stream_sha256(["rclone", "cat", self.spec(rel)] + self._flags(), self.timeout, env=self.env)
        if rc != 0:
            raise BackupError("download for verification failed at %s: %s" % (self.dest, sanitize(err.decode("utf-8", "replace"))))
        return digest, size

    def cat_bytes(self, rel, limit=8 * 1024 * 1024):
        rc, out, err = self._rc(["cat", self.spec(rel), "--count", str(limit)], 300)
        if rc != 0:
            raise BackupError("cannot read %s at %s: %s" % (os.path.basename(rel), self.dest, err))
        return out

    def fetch_file(self, rel, local):
        rc, _, err = self._rc(["copyto", self.spec(rel), local])
        if rc != 0:
            raise BackupError("download failed from %s: %s" % (self.dest, err))

    # ---------------------------------------------------------------- independent verification
    def verify_file(self, rel, size, sha256):
        """Prove existence, size and SHA-256 of ONE remote file. Returns the method used. Raises on any doubt."""
        listing = self.list_dir(os.path.dirname(rel))
        name = os.path.basename(rel)
        if name not in listing:
            raise BackupError("verify: %s is missing at %s" % (name, self.dest))
        if listing[name] != size:
            raise BackupError("verify: size mismatch for %s at %s (remote %d, local %d)" % (name, self.dest, listing[name], size))
        method = None
        if self.verify_mode in ("auto", "hash"):
            h = self.remote_hash(rel)
            if h is not None and HEX64.match(h):
                if h != sha256:
                    raise BackupError("verify: SHA-256 mismatch for %s at %s" % (name, self.dest))
                method = "remote-sha256"
            elif self.verify_mode == "hash":
                raise BackupError("verify: %s offers no SHA-256 and BACKUP_REMOTE_VERIFY_MODE=hash" % self.dest)
        if method is None:
            digest, got = self.download_hash(rel)
            if got != size or digest != sha256:
                raise BackupError("verify: downloaded copy of %s at %s does not match (size/SHA-256)" % (name, self.dest))
            method = "download-sha256"
        return method
