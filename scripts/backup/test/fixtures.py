"""Shared fixtures for the backupctl tests: ephemeral GPG keys, fake docker/curl/rclone/alert-hook, env builder."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
BACKUP_DIR = os.path.join(ROOT, "scripts", "backup")
sys.path.insert(0, BACKUP_DIR)
REAL_RCLONE = shutil.which("rclone")
PW = "synthetic-password-not-real"
KEYS = ["carpet/aaaa1111-0000.webp", "carpet/bbbb2222-0000.webp", "shop/cccc3333-0000.webp"]

FAKE_DOCKER = r'''#!/usr/bin/env bash
set -uo pipefail
D="$(cd "$(dirname "$0")" && pwd)"
printf '%s|%s\n' "${BROKER_VIA:-direct}" "$*" >> "$D/docker-args.log"
if [[ -n "${BROKER_VIA:-}" ]]; then env | grep -E '^(DOCKER_|HOME=|EVIL|LD_|BROKER_|PATH=)' | sort >> "$D/docker-env.log"; fi
case " $* " in
  *" inspect "*)
    name="${@: -1}"
    if [[ -f "$D/inspect-$name.json" ]]; then cat "$D/inspect-$name.json"; else echo '[]'; fi; exit 0 ;;
  *" mongodump --version "*) echo 'mongodump version 100.11.0' ;;
  *" mongosh "*)
    cat > "$D/mongosh-stdin.js"
    if grep -q 'listDatabases:1,nameOnly' "$D/mongosh-stdin.js"; then printf 'banner\n["admin","carpet"]\n'
    elif grep -q 'keyRe' "$D/mongosh-stdin.js"; then cat "$D/image-keys.json"
    elif grep -q 'countDocuments' "$D/mongosh-stdin.js"; then if [[ -f "$D/restored.bin" ]]; then cat "$D/restore-stats.json"; else echo '{"admin":{}}'; fi
    else echo "unexpected mongosh script" >&2; exit 91; fi ;;
  *" mongorestore "*)
    cat > "$D/restored.bin"; echo "restored $(stat -c %s "$D/restored.bin")" >> "$D/restore-calls.log"
    if [[ -f "$D/restore-fail" ]]; then echo "synthetic restore failure" >&2; exit 5; fi ;;
  *" mongodump "*)
    cat > /dev/null
    if [[ -f "$D/dump-big" ]]; then head -c 33554432 /dev/zero; exit 0; fi
    if [[ -f "$D/dump-fail" ]]; then echo "synthetic mongodump failure mongodb://u:p@h" >&2; exit 42; fi
    printf 'SYNTHETIC-MONGO-ARCHIVE-%s\n' "$(cat "$D/dump-salt" 2>/dev/null || echo 0)" ;;
  *) echo "unexpected fake docker args: $*" >&2; exit 90 ;;
esac
'''

FAKE_CURL = r'''#!/usr/bin/env bash
D="$(cd "$(dirname "$0")" && pwd)"
out=""; maxs=""; url=""
while (( $# )); do case "$1" in --output) out="$2"; shift 2;; --max-filesize) maxs="$2"; shift 2;; --*) if [[ "$1" =~ ^--(max-time|proto|max-redirs)$ ]]; then shift 2; else shift; fi;; *) url="$1"; shift;; esac; done
key="${url#https://media.example.invalid/}"; f="$D/images/${key//\//_}"
printf '%s\n' "$url" >> "$D/curl.log"
[[ -f "$f" ]] || exit 22
if [[ -n "$maxs" && "$(stat -c %s "$f")" -gt "$maxs" ]]; then exit 63; fi
cp "$f" "$out"
'''

FAKE_RCLONE = r'''#!/usr/bin/env bash
D="$(cd "$(dirname "$0")" && pwd)"
printf '%s\n' "$*" >> "$D/rclone.log"
if [[ -f "$D/fail-remote" ]] && [[ "$*" == *"$(cat "$D/fail-remote"):"* ]]; then echo "synthetic network failure" >&2; exit 1; fi
if [[ -f "$D/bad-hash" && "$1" == hashsum ]]; then echo "0000000000000000000000000000000000000000000000000000000000000000  x"; exit 0; fi
if [[ -f "$D/no-hash" && "$1" == hashsum ]]; then exit 1; fi
exec "__REAL__" "$@"
'''

HOOK = '#!/usr/bin/env bash\necho "$1|$2|$3" >> "$(dirname "$0")/alerts.log"\n'


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not REAL_RCLONE:
            raise unittest.SkipTest("rclone is not installed: remote-destination tests are NOT VERIFIED in this run")
        if os.getuid() == 0:
            raise unittest.SkipTest("must run unprivileged (backup-mongo.sh refuses root)")
        cls.T = tempfile.mkdtemp(prefix="bkt-")
        os.chmod(cls.T, 0o700)
        cls.home = os.path.join(cls.T, "home"); os.mkdir(cls.home, 0o700)
        cls.full = os.path.join(cls.T, "gpg-full"); os.mkdir(cls.full, 0o700)
        cls.pub = os.path.join(cls.T, "gpg-pub"); os.mkdir(cls.pub, 0o700)
        cls._gpg(cls.full, "--passphrase", "", "--quick-generate-key", "Synthetic <s@example.invalid>", "rsa2048", "encr", "1d")
        out = cls._gpg(cls.full, "--with-colons", "--list-keys")
        cls.fpr = [l.split(":")[9] for l in out.splitlines() if l.startswith("fpr")][0]
        pubkey = subprocess.run(["gpg", "--batch", "--export", cls.fpr], env=cls._genv(cls.full), capture_output=True).stdout
        subprocess.run(["gpg", "--batch", "--import"], input=pubkey, env=cls._genv(cls.pub), capture_output=True)
        subprocess.run(["gpgconf", "--kill", "all"], env=cls._genv(cls.full), capture_output=True)

    @classmethod
    def _genv(cls, h):
        return {"PATH": os.environ["PATH"], "GNUPGHOME": h, "HOME": cls.home}

    @classmethod
    def _gpg(cls, h, *a):
        r = subprocess.run(["gpg", "--batch"] + list(a), env=cls._genv(h), capture_output=True, text=True)
        return r.stdout

    @classmethod
    def tearDownClass(cls):
        for h in (cls.full, cls.pub):
            subprocess.run(["gpgconf", "--kill", "all"], env=cls._genv(h), capture_output=True)
        shutil.rmtree(cls.T, ignore_errors=True)

    # ------------------------------------------------------------ per-test sandbox
    def setUp(self):
        self.S = tempfile.mkdtemp(prefix="case-", dir=self.T)
        self.bin = os.path.join(self.S, "bin"); os.mkdir(self.bin)
        for name, text in (("docker", FAKE_DOCKER), ("curl", FAKE_CURL), ("rclone", FAKE_RCLONE.replace("__REAL__", REAL_RCLONE)), ("hook.sh", HOOK)):
            p = os.path.join(self.bin, name)
            open(p, "w").write(text); os.chmod(p, 0o755)
        self.hook = os.path.join(self.bin, "hook.sh")
        self.pars = os.path.join(self.S, "remote-pars"); self.gd = os.path.join(self.S, "remote-gd")
        os.makedirs(self.pars); os.makedirs(self.gd)
        self.rconf = os.path.join(self.S, "rclone.conf")
        open(self.rconf, "w").write("[parspack]\ntype = alias\nremote = %s\n[gdrive]\ntype = alias\nremote = %s\n" % (self.pars, self.gd))
        os.chmod(self.rconf, 0o600)
        self.secrets = os.path.join(self.S, "mongo.env")
        open(self.secrets, "w").write("MONGO_BACKUP_USER=test_backup\nMONGO_BACKUP_PASSWORD=%s\n" % PW); os.chmod(self.secrets, 0o600)
        self.base = os.path.join(self.S, "backups"); os.mkdir(self.base, 0o700)
        self.cfgdir = os.path.join(self.S, "etc"); os.mkdir(self.cfgdir)
        open(os.path.join(self.bin, "image-keys.json"), "w").write(json.dumps(KEYS) + "\n")

    def tearDown(self):
        shutil.rmtree(self.S, ignore_errors=True)

    def env(self, **over):
        e = {"PATH": "%s:%s" % (self.bin, os.environ["PATH"]), "HOME": self.home, "BACKUP_CONFIG_DIR": self.cfgdir,
             "BACKUP_ENVIRONMENT": "staging", "MONGO_CONTAINER": "staging-mongo", "BACKUP_BASE_DIR": self.base,
             "GNUPGHOME": self.pub, "BACKUP_GPG_FINGERPRINT": self.fpr, "BACKUP_SECRETS_FILE": self.secrets,
             "RCLONE_CONFIG": self.rconf, "PARSPACK_REMOTE": "parspack", "PARSPACK_BUCKET": "bucket",
             "GDRIVE_REMOTE": "gdrive", "GDRIVE_ROOT_FOLDER_ID": "1234567890abcdef", "BACKUP_ALERT_HOOK": self.hook,
             "MIN_FREE_KB": "1024", "BACKUP_WARN_FREE_KB": "2048", "BACKUP_ALERT_COOLDOWN_MINUTES": "0",
             "BACKUP_RETRY_BASE_SECONDS": "10", "BACKUP_DOCKER_MODE": "direct"}
        e.update(over)
        return {k: v for k, v in e.items() if v is not None}

    def ctl(self, *args, **over):
        r = subprocess.run(["bash", os.path.join(BACKUP_DIR, "backupctl.sh")] + list(args), env=self.env(**over),
                           capture_output=True, text=True, timeout=300)
        self.last = r
        return r

    def paths(self, env="staging"):
        from bk.state import Paths
        return Paths(self.base, env)

    def alerts(self):
        p = os.path.join(self.bin, "alerts.log")
        return open(p).read().splitlines() if os.path.exists(p) else []

    def rclone_log(self):
        p = os.path.join(self.bin, "rclone.log")
        return open(p).read().splitlines() if os.path.exists(p) else []

    def flag(self, name, content=""):
        open(os.path.join(self.bin, name), "w").write(content)

    def unflag(self, name):
        try:
            os.unlink(os.path.join(self.bin, name))
        except FileNotFoundError:
            pass

    def tree_text(self, root):
        """All bytes of all files under root (for secret/plaintext scans)."""
        blobs = []
        for d, _, fs in os.walk(root):
            for f in fs:
                try:
                    blobs.append(open(os.path.join(d, f), "rb").read())
                except OSError:
                    pass
        return b"\n".join(blobs)


def _load_broker():
    import importlib.util
    spec = importlib.util.spec_from_file_location("docker_broker_mod", os.path.join(BACKUP_DIR, "broker", "docker-broker.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    sys.modules["docker_broker_mod"] = mod


_load_broker()
