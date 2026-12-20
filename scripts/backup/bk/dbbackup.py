"""Database (and config) backup orchestration: local dump via backup-mongo.sh 10.1.5, upload, verify, retry."""
import os
import re
import shutil

from . import alert, configarchive
from .remote import Remote
from .state import (COMPONENT_FILES, DESTS, Paths, clear_queue, due, list_records, load_record, local_size_bytes,
                    new_record, queue_entries, record_failure, active_queue_count, refresh_status, save_record)
from .util import BackupError, log, run, sanitize, sha256_file, utc_now_iso

ID_RE = re.compile(r"^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}$")


def secrets_path(cfg, environ):
    p = cfg["BACKUP_SECRETS_FILE"]
    if not p and environ.get("CREDENTIALS_DIRECTORY"):
        p = os.path.join(environ["CREDENTIALS_DIRECTORY"], "backup-secrets")
    return p


def prepare_secrets(cfg, environ):
    """Make cfg['BACKUP_SECRETS_FILE'] point at a file backup-mongo.sh accepts (owned by the service user, no group/other bits).
    A systemd credential is root-owned with an ACL for the service user (observed on real systemd, Phase 10.3.2), so it is
    copied into the unit's private RuntimeDirectory (tmpfs, 0700) for the duration of the run and removed afterwards."""
    import atexit
    import stat
    if cfg["BACKUP_SECRETS_FILE"]:
        return
    cd = environ.get("CREDENTIALS_DIRECTORY")
    if not cd:
        raise BackupError("BACKUP_SECRETS_FILE is required (or a systemd credential named backup-secrets)")
    src = os.path.join(cd, "backup-secrets")
    st = os.lstat(src)
    if stat.S_ISREG(st.st_mode) and st.st_uid == os.getuid() and not st.st_mode & 0o077:
        cfg["BACKUP_SECRETS_FILE"] = src
        return
    rd = (environ.get("RUNTIME_DIRECTORY") or "").split(":")[0]
    if not rd or not os.path.isdir(rd) or os.lstat(rd).st_uid != os.getuid() or os.lstat(rd).st_mode & 0o077:
        raise BackupError("the systemd credential is not owned by the service user and no private RuntimeDirectory (0700) is available")
    dst = os.path.join(rd, "backup-secrets")
    try:
        os.unlink(dst)
    except FileNotFoundError:
        pass
    with open(src, "rb") as fin:
        data = fin.read()
    fd = os.open(dst, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as fout:
        fout.write(data)
    atexit.register(lambda: os.path.exists(dst) and os.unlink(dst))
    cfg["BACKUP_SECRETS_FILE"] = dst


def free_kb(path):
    st = os.statvfs(path)
    return st.f_bavail * st.f_frsize // 1024


def guard_capacity(cfg, paths):
    """Queue and disk limits: refuse to create yet another local backup when the pending queue is already too big."""
    if active_queue_count(paths) >= int(cfg["BACKUP_QUEUE_MAX_ENTRIES"]):
        raise BackupError("retry queue is full (BACKUP_QUEUE_MAX_ENTRIES); new backup refused")
    pending = sum(local_size_bytes(r) for r in list_records(paths) if r["status"] != "SUCCESS")
    if pending > int(cfg["BACKUP_MAX_TEMP_BYTES"]):
        raise BackupError("local bytes of unfinished backups exceed BACKUP_MAX_TEMP_BYTES; new backup refused")
    if os.path.isdir(cfg["BACKUP_BASE_DIR"]) and free_kb(cfg["BACKUP_BASE_DIR"]) < int(cfg["MIN_FREE_KB"]):
        raise BackupError("free disk space is below MIN_FREE_KB")


def run_local_backup(cfg, paths, environ, scripts_dir):
    guard_capacity(cfg, paths)
    sp = secrets_path(cfg, environ)
    child_env = {"PATH": environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"), "HOME": environ.get("HOME", ""),
                 "ENVIRONMENT": cfg["BACKUP_ENVIRONMENT"], "BACKUP_BASE_DIR": cfg["BACKUP_BASE_DIR"],
                 "MONGO_CONTAINER": cfg["MONGO_CONTAINER"], "MONGO_HOSTS": cfg["MONGO_HOSTS"], "MONGO_RS": cfg["MONGO_RS"],
                 "MIN_FREE_KB": cfg["MIN_FREE_KB"], "BACKUP_GPG_FINGERPRINT": cfg["BACKUP_GPG_FINGERPRINT"],
                 "GNUPGHOME": cfg["GNUPGHOME"], "BACKUP_SECRETS_FILE": sp}
    if environ.get("STOREFRONT_BACKUP_BROKER_SOCKET"):
        child_env["STOREFRONT_BACKUP_BROKER_SOCKET"] = environ["STOREFRONT_BACKUP_BROKER_SOCKET"]
    log("info", "starting local dump (backup-mongo.sh)")
    rc, out, err = run(["bash", os.path.join(scripts_dir, "backup-mongo.sh")], int(cfg["BACKUP_DUMP_TIMEOUT_SECONDS"]), env=child_env)
    if rc != 0:
        raise BackupError("local backup failed (exit %d): %s" % (rc, sanitize(err.decode("utf-8", "replace")[-400:])))
    kv = dict(line.split("=", 1) for line in out.decode().splitlines() if "=" in line)
    bid, bdir = kv.get("BACKUP_ID", ""), kv.get("BACKUP_DIR", "")
    if kv.get("BACKUP_RESULT") != "LOCAL_COMPLETE" or kv.get("LOCAL_STATUS") != "SUCCESS" or not ID_RE.match(bid):
        raise BackupError("backup-mongo.sh did not report a complete local backup")
    root = os.path.realpath(paths.backups_dir)
    if not os.path.realpath(bdir).startswith(root + os.sep) or not os.path.isdir(bdir):
        raise BackupError("backup directory is outside the environment's backup tree")
    verify_local(cfg, scripts_dir, bdir)
    paths.ensure()
    rec = new_record(cfg["BACKUP_ENVIRONMENT"], bid, bdir, {"db": bdir})
    save_record(paths, rec)
    log("info", "local backup %s complete and verified offline" % bid)
    return rec


def verify_local(cfg, scripts_dir, bdir):
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "EXPECTED_GPG_FINGERPRINT": cfg["BACKUP_GPG_FINGERPRINT"]}
    rc, out, err = run(["bash", os.path.join(scripts_dir, "verify-local-backup.sh"), bdir], 600, env=env)
    if rc != 0:
        raise BackupError("local verification failed: %s" % sanitize((err or out).decode("utf-8", "replace")[-300:]))


def add_config_component(cfg, paths, rec, environ, root="/"):
    try:
        cdir = configarchive.build(cfg, paths, rec["backup_id"], root=root)
    except BackupError as exc:
        rec["local_failures"].append("config: %s" % sanitize(exc, 150))
        save_record(paths, rec)
        alert.send(cfg, paths, "backup-config", rec["backup_id"], "config archive failed: %s" % sanitize(exc, 80))
        return False
    rec["components"]["config"] = {"local": "COMPLETE", "dir": cdir,
                                   "destinations": {x: {"status": "PENDING", "files": {}} for x in DESTS}}
    save_record(paths, rec)
    return True


def remote_dir(rec, comp):
    bid = rec["backup_id"]
    if comp == "db":
        return "db/%s/%s/%s/%s" % (bid[0:4], bid[4:6], bid[6:8], bid)
    return "config/%s" % bid


def _upload_component(remote, rec, comp, cinfo, dest):
    dinfo = cinfo["destinations"][dest]
    base = remote_dir(rec, comp)
    local_dir = cinfo["dir"]
    for name in COMPONENT_FILES[comp]:
        if name in dinfo["files"] and dinfo["files"][name].get("verified_at_utc"):
            continue  # already independently verified at this destination: never uploaded again
        lp = os.path.join(local_dir, name)
        if not os.path.isfile(lp):
            raise BackupError("local file %s is missing" % name)
        size, sha = os.path.getsize(lp), sha256_file(lp)
        rel = "%s/%s" % (base, name)
        listing = remote.list_dir(base)
        if name not in listing:
            remote.upload_file(lp, rel)
        method = remote.verify_file(rel, size, sha)
        dinfo["files"][name] = {"size": size, "sha256": sha, "verified_at_utc": utc_now_iso(), "method": method}


def upload_backup(cfg, paths, rec, scripts_dir, only_dest=None):
    """Independent upload + verification per destination. A failure at one destination never touches the other."""
    results = {}
    try:
        verify_local(cfg, scripts_dir, rec["components"]["db"]["dir"])
        if "config" in rec["components"]:
            configarchive.verify_local(rec["components"]["config"]["dir"])
    except BackupError as exc:
        rec["local_failures"].append("local copy no longer verifies: %s" % sanitize(exc, 120))
        refresh_status(paths, rec)
        alert.send(cfg, paths, "backup-failed", rec["backup_id"], "local copy failed verification before upload")
        return {d: "SKIPPED" for d in DESTS}
    for dest in DESTS:
        if only_dest and dest != only_dest:
            continue
        if all(c["destinations"][dest]["status"] == "VERIFIED" for c in rec["components"].values()):
            results[dest] = "VERIFIED"
            continue
        remote = Remote(cfg, dest)
        try:
            for comp, cinfo in rec["components"].items():
                if cinfo["destinations"][dest]["status"] == "VERIFIED":
                    continue
                _upload_component(remote, rec, comp, cinfo, dest)
                cinfo["destinations"][dest]["status"] = "VERIFIED"
                cinfo["destinations"][dest]["verified_at_utc"] = utc_now_iso()
                save_record(paths, rec)
            clear_queue(paths, rec["backup_id"], dest)
            results[dest] = "VERIFIED"
            log("info", "%s verified at %s" % (rec["backup_id"], dest))
        except BackupError as exc:
            save_record(paths, rec)
            q = record_failure(paths, cfg, rec["backup_id"], dest, sanitize(exc))
            results[dest] = q["state"]
            log("warn", "%s at %s failed (attempt %d, %s): %s" % (rec["backup_id"], dest, q["attempts"], q["state"], sanitize(exc, 160)))
            alert.send(cfg, paths, "backup-upload-failed", "%s:%s" % (rec["backup_id"], dest),
                       "%s attempt %d state %s" % (dest, q["attempts"], q["state"]))
    st = refresh_status(paths, rec)
    results["overall"] = st
    return results


def retry_due(cfg, paths, scripts_dir, now=None):
    """Process ONLY queue records that are due; only their own destination is touched."""
    done = []
    for q in queue_entries(paths):
        if not due(q, now):
            continue
        try:
            rec = load_record(paths, q["backup_id"])
        except BackupError:
            continue
        res = upload_backup(cfg, paths, rec, scripts_dir, only_dest=q["destination"])
        done.append((q["backup_id"], q["destination"], res.get(q["destination"])))
    return done


def verify_backup(cfg, paths, bid, scripts_dir, remote=False):
    rec = load_record(paths, bid)
    verify_local(cfg, scripts_dir, rec["components"]["db"]["dir"])
    if "config" in rec["components"]:
        configarchive.verify_local(rec["components"]["config"]["dir"])
    report = {"backup_id": bid, "status": rec["status"], "destinations": {}}
    for dest in DESTS:
        ok = True
        if remote:
            r = Remote(cfg, dest)
            for comp, cinfo in rec["components"].items():
                if cinfo["destinations"][dest]["status"] != "VERIFIED":
                    ok = False
                    continue
                for name, meta in cinfo["destinations"][dest]["files"].items():
                    try:
                        r.verify_file("%s/%s" % (remote_dir(rec, comp), name), meta["size"], meta["sha256"])
                    except BackupError as exc:
                        log("error", sanitize(exc))
                        ok = False
        else:
            ok = all(c["destinations"][dest]["status"] == "VERIFIED" for c in rec["components"].values())
        report["destinations"][dest] = "VERIFIED" if ok else "NOT_VERIFIED"
    return report
