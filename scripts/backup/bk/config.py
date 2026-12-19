"""Central configuration contract: schema, trusted env-file loading, validation, generated docs."""
import os
import re
import stat

from .util import BackupError

SCHEMA_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "config-schema.tsv")  # scripts/backup/config-schema.tsv
SECRET_NAME = re.compile(r"(PASSWORD|SECRET|TOKEN|ACCESS_KEY|PRIVATE)", re.I)
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*$")
RS_RE = re.compile(r"^[A-Za-z0-9_-]+$")
HOSTS_RE = re.compile(r"^[A-Za-z0-9._-]+:[0-9]{1,5}(,[A-Za-z0-9._-]+:[0-9]{1,5})*$")
PREFIX_RE = re.compile(r"^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$")
URL_RE = re.compile(r"^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~%/-]*)?$")
GDRIVE_RE = re.compile(r"^[A-Za-z0-9_-]{10,}$")
FPR_RE = re.compile(r"^[0-9A-Fa-f]{40}$")
FILE_VARS_MUST_BE_SECRET_MODE = ("RCLONE_CONFIG",)


class Var:
    def __init__(self, row):
        (self.name, self.type, self.required, self.default, self.group, self.desc, self.security) = row
        self.required = self.required == "yes"


def load_schema(path=SCHEMA_PATH):
    out = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if not line or line.startswith("#"):
                continue
            row = line.split("\t")
            if len(row) != 7:
                raise BackupError("schema row malformed: %s" % row[0])
            out.append(Var(row))
    return out


def _check_type(v, value):
    t = v.type
    if t.startswith("enum:"):
        if value not in t[5:].split(","):
            raise BackupError("%s must be one of %s" % (v.name, t[5:].replace(",", "|")))
    elif t.startswith("int:"):
        _, lo, hi = t.split(":")
        if not re.fullmatch(r"[0-9]+", value) or not (int(lo) <= int(value) <= int(hi)):
            raise BackupError("%s must be an integer between %s and %s" % (v.name, lo, hi))
    elif t == "bool":
        if value not in ("0", "1"):
            raise BackupError("%s must be 0 or 1" % v.name)
    elif t == "abspath":
        if not value.startswith("/") or "\x00" in value or "/../" in value + "/" or "\n" in value:
            raise BackupError("%s must be an absolute path without '..'" % v.name)
    elif t == "name":
        if not NAME_RE.match(value):
            raise BackupError("%s has an invalid name" % v.name)
    elif t == "rsname":
        if not RS_RE.match(value):
            raise BackupError("%s has an invalid name" % v.name)
    elif t == "fpr":
        if not FPR_RE.match(value):
            raise BackupError("%s must be a full 40-hex-digit fingerprint" % v.name)
    elif t == "hostlist":
        if not HOSTS_RE.match(value):
            raise BackupError("%s must be host:port[,host:port...]" % v.name)
    elif t == "urlhttps":
        if not URL_RE.match(value) or "@" in value:
            raise BackupError("%s must be an https URL without credentials" % v.name)
    elif t == "prefix":
        if not PREFIX_RE.match(value) or ".." in value.split("/"):
            raise BackupError("%s must be a relative path of safe segments" % v.name)
    elif t == "gdriveid":
        if not GDRIVE_RE.match(value):
            raise BackupError("%s is not a valid Google Drive folder id" % v.name)
    elif t == "text":
        if re.search(r"[\x00-\x1f]", value):
            raise BackupError("%s contains control characters" % v.name)
    else:
        raise BackupError("unknown schema type %s" % t)


def check_trusted_file(path, what):
    """Env/config files must not be symlinks, and must not be writable by group/other; owner root or current user."""
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        raise BackupError("%s does not exist" % what)
    if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
        raise BackupError("%s must be a regular file (no symlink)" % what)
    if st.st_uid not in (0, os.getuid()):
        raise BackupError("%s has an untrusted owner" % what)
    if st.st_mode & 0o022:
        raise BackupError("%s is writable by group/other" % what)


def parse_env_file(path):
    """Parse KEY=VALUE lines. Never executes or expands anything."""
    check_trusted_file(path, "environment file %s" % os.path.basename(path))
    out = {}
    with open(path, encoding="utf-8") as f:
        for n, raw in enumerate(f, 1):
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            m = re.fullmatch(r"([A-Z][A-Z0-9_]*)=(.*)", line)
            if not m:
                raise BackupError("%s line %d is not KEY=VALUE" % (os.path.basename(path), n))
            key, val = m.group(1), m.group(2)
            q = re.fullmatch(r"\"(.*)\"|'(.*)'", val)
            if q:
                val = q.group(1) if q.group(1) is not None else q.group(2)
            if "$" in val or "`" in val:
                raise BackupError("%s line %d: variable/command expansion is not supported" % (os.path.basename(path), n))
            if key in out:
                raise BackupError("%s defines %s twice" % (os.path.basename(path), key))
            out[key] = val
    return out


def resolve(environ, files=(), mode="backup"):
    """Merge parsed env files with the process environment. A key present in both with different values is an error
    (no ambiguous precedence). Returns the validated dict of all schema variables (defaults applied)."""
    schema = load_schema()
    known = {v.name for v in schema}
    merged = {}
    for fpath in files:
        for k, val in parse_env_file(fpath).items():
            if SECRET_NAME.search(k) and k != "BACKUP_SECRETS_FILE":  # a PATH to the credential file, never its content
                raise BackupError("secret-like setting %s must not be in an environment file" % k)
            if k not in known:
                raise BackupError("unknown setting %s in %s" % (k, os.path.basename(fpath)))
            if k in merged and merged[k] != val:
                raise BackupError("%s is defined with different values in several environment files" % k)
            merged[k] = val
    for k in list(environ):
        if k in known and k in merged and environ[k] != merged[k] and environ[k] != "":
            raise BackupError("%s differs between the process environment and the environment files" % k)
    for v in schema:
        if v.name in environ and environ[v.name] != "":
            merged.setdefault(v.name, environ[v.name])
    # Removed/renamed settings fail loudly instead of being ignored.
    if "GPG_RECIPIENT" in environ:
        raise BackupError("GPG_RECIPIENT was removed; use BACKUP_GPG_FINGERPRINT")
    # Compatibility: ENVIRONMENT (backup-mongo.sh name) is accepted as an alias of BACKUP_ENVIRONMENT.
    legacy_env = environ.get("ENVIRONMENT", "")
    if legacy_env:
        if "BACKUP_ENVIRONMENT" in merged and merged["BACKUP_ENVIRONMENT"] != legacy_env:
            raise BackupError("ENVIRONMENT and BACKUP_ENVIRONMENT disagree")
        merged.setdefault("BACKUP_ENVIRONMENT", legacy_env)
    cfg = {}
    for v in schema:
        val = merged.get(v.name)
        if val is None or val == "":
            relaxed = mode == "restore" and v.name in ("MONGO_CONTAINER", "GNUPGHOME", "BACKUP_GPG_FINGERPRINT")
            if v.required and v.name not in ("BACKUP_SECRETS_FILE",) and not relaxed:
                raise BackupError("%s is required" % v.name)
            val = v.default
        if val != "":
            _check_type(v, val)
        cfg[v.name] = val
    _cross_checks(cfg, environ, mode)
    return cfg


def _cross_checks(cfg, environ, mode="backup"):
    env = cfg["BACKUP_ENVIRONMENT"]
    c = cfg["MONGO_CONTAINER"]
    if mode == "restore":
        if not cfg["BACKUP_RESTORE_CONTAINER"] or not cfg["BACKUP_RESTORE_GNUPGHOME"]:
            raise BackupError("restore needs BACKUP_RESTORE_CONTAINER and BACKUP_RESTORE_GNUPGHOME")
        return
    if env == "production" and "staging" in c:
        raise BackupError("production backup refuses a staging container name")
    if env == "staging" and "staging" not in c:
        raise BackupError("staging backup requires a container name containing 'staging'")
    if int(cfg["BACKUP_WARN_FREE_KB"]) < int(cfg["MIN_FREE_KB"]):
        raise BackupError("BACKUP_WARN_FREE_KB must not be smaller than MIN_FREE_KB")
    if int(cfg["BACKUP_RETRY_MAX_SECONDS"]) < int(cfg["BACKUP_RETRY_BASE_SECONDS"]):
        raise BackupError("BACKUP_RETRY_MAX_SECONDS must not be smaller than BACKUP_RETRY_BASE_SECONDS")
    if cfg["PARSPACK_REMOTE"] == cfg["GDRIVE_REMOTE"]:
        raise BackupError("PARSPACK_REMOTE and GDRIVE_REMOTE must be different remotes")
    if not cfg["BACKUP_SECRETS_FILE"] and not environ.get("CREDENTIALS_DIRECTORY"):
        raise BackupError("BACKUP_SECRETS_FILE is required (or a systemd credential named backup-secrets)")
    if cfg["BACKUP_IMAGES_ENABLED"] == "1":
        for k in ("IMAGE_SOURCE_BASE_URL", "IMAGE_DB_NAME"):
            if not cfg[k]:
                raise BackupError("%s is required when BACKUP_IMAGES_ENABLED=1" % k)
    if cfg["BACKUP_RESTORE_GNUPGHOME"] and cfg["BACKUP_RESTORE_GNUPGHOME"] == cfg["GNUPGHOME"]:
        raise BackupError("BACKUP_RESTORE_GNUPGHOME must differ from GNUPGHOME (the backup host keyring holds no private key)")
    rc = cfg["BACKUP_RESTORE_CONTAINER"]
    if rc and (not rc.startswith("restore-") or rc == c):
        raise BackupError("BACKUP_RESTORE_CONTAINER must start with 'restore-' and differ from the live container")
    if cfg["BACKUP_RETENTION_ENABLED"] == "1" and int(cfg["BACKUP_RETENTION_DAILY"]) < 1:
        raise BackupError("BACKUP_RETENTION_DAILY must be at least 1")
    if os.path.realpath(cfg["BACKUP_BASE_DIR"]) in ("/", "/etc", "/usr", "/var", "/home", "/root"):
        raise BackupError("BACKUP_BASE_DIR is a system directory")


def env_files(environ, config_dir=None):
    """Central env files for one environment (shared + environment specific), only those that exist."""
    base = config_dir or environ.get("BACKUP_CONFIG_DIR", "/etc/storefront")
    env = environ.get("BACKUP_ENVIRONMENT") or environ.get("ENVIRONMENT") or ""
    if env not in ("production", "staging"):
        raise BackupError("BACKUP_ENVIRONMENT must be production or staging (set it before the config is loaded)")
    return [p for p in (os.path.join(base, "backup.env"), os.path.join(base, "backup-%s.env" % env)) if os.path.exists(p)]


# -------------------------------------------------------------------- generated documents
def example_text(env=None):
    """backup.env.example generator. env=None -> shared file; env=production|staging -> environment file."""
    schema = load_schema()
    shared_groups = ("general", "alert", "mongo", "remote", "retry", "config", "images", "retention", "restore")
    lines = []
    if env is None:
        lines += ["# backup.env.example - shared, NON-SECRET settings for backupctl.sh (Phase 10.2).",
                  "# Install as /etc/storefront/backup.env (root:root 0644). Generated from scripts/backup/config-schema.tsv.",
                  "# NEVER put passwords, keys or tokens here. Credentials live in a private file or a systemd credential.", ""]
        per_env = {"BACKUP_ENVIRONMENT", "MONGO_CONTAINER", "BACKUP_BASE_DIR", "GNUPGHOME", "MONGO_HOSTS", "PARSPACK_PREFIX", "GDRIVE_PREFIX", "BACKUP_SECRETS_FILE", "BACKUP_RESTORE_CONTAINER"}
        for g in shared_groups:
            items = [v for v in schema if v.group == g and v.name not in per_env]
            if not items:
                continue
            lines.append("# ---- %s" % g)
            for v in items:
                lines += _var_block(v)
    else:
        lines += ["# backup-%s.env.example - settings that differ per environment (%s)." % (env, env),
                  "# Install as /etc/storefront/backup-%s.env (root:root 0644). Values below are PLACEHOLDERS, not real settings." % env, ""]
        cont = "storefront-mongo" if env == "production" else "staging-mongo"
        vals = {"BACKUP_ENVIRONMENT": env, "MONGO_CONTAINER": cont, "MONGO_HOSTS": cont + ":27017",
                "BACKUP_BASE_DIR": "/opt/storefront/backups" if env == "production" else "/opt/storefront-staging/backups",
                "GNUPGHOME": "/opt/storefront/backup-gnupg" if env == "production" else "/opt/storefront-staging/backup-gnupg",
                "PARSPACK_PREFIX": "storefront-backups", "GDRIVE_PREFIX": "storefront-backups",
                "BACKUP_SECRETS_FILE": "/opt/storefront/secrets/backup-mongo.env" if env == "production" else "/opt/storefront-staging/secrets/backup-mongo.env"}
        for v in schema:
            if v.name in vals:
                lines += _var_block(v, vals[v.name])
        lines.append("# BACKUP_RESTORE_CONTAINER is set only on the isolated restore machine, never on a production host.")
        lines.append("")
    return "\n".join(lines).rstrip("\n") + "\n"


def _var_block(v, value=None):
    req = "REQUIRED" if v.required else "optional"
    out = ["# %s | type=%s | %s | default=%s" % (v.name, v.type, req, v.default if v.default != "" else "(none)"),
           "# %s" % v.desc]
    if v.security:
        out.append("# امنیت: %s" % v.security)
    if value is None:
        value = v.default if v.default != "" else "CHANGE_ME" if v.required else ""
    placeholder = v.required and v.default == "" and value in ("CHANGE_ME", "")
    out.append(("# " if (value == "" and not v.required) else "") + "%s=%s" % (v.name, value))
    if placeholder:
        out[-1] = "%s=CHANGE_ME" % v.name
    out.append("")
    return out


def reference_markdown():
    schema = load_schema()
    out = ["# Phase 10 — مرجع متغیرهای Backup (تولیدشده از `scripts/backup/config-schema.tsv`)", "",
           "> این فایل را دستی ویرایش نکن. با `bash scripts/backup/backupctl.sh schema --markdown` بازتولید می‌شود و تست آن را با کد مقایسه می‌کند.", "",
           "| متغیر | نوع | الزام | پیش‌فرض | گروه | کاربرد | نکته امنیتی |", "|---|---|---|---|---|---|---|"]
    for v in schema:
        out.append("| `%s` | `%s` | %s | %s | %s | %s | %s |" % (
            v.name, v.type, "Required" if v.required else "Optional",
            ("`%s`" % v.default) if v.default != "" else "—", v.group, v.desc, v.security or "—"))
    return "\n".join(out) + "\n"
