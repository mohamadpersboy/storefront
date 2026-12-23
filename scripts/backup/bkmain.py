#!/usr/bin/env python3
"""backupctl command implementation (invoked by scripts/backup/backupctl.sh). Python 3.10+, standard library only."""
import argparse
import fcntl
import json
import os
import re
import shutil
import stat
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bk import alert, config, configarchive, dbbackup, images, restore, retention, state, util  # noqa: E402
from bk.remote import Remote  # noqa: E402
from bk.util import BackupError, log, sanitize, utc_now, utc_now_iso, parse_iso  # noqa: E402

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
EXIT_OK, EXIT_FAIL, EXIT_USAGE, EXIT_PARTIAL, EXIT_BUSY = 0, 1, 2, 3, 4


def load_config(args, mode="backup"):
    environ = dict(os.environ)
    if getattr(args, "env", None):
        if environ.get("BACKUP_ENVIRONMENT") not in (None, "", args.env):
            raise BackupError("--env disagrees with BACKUP_ENVIRONMENT")
        environ["BACKUP_ENVIRONMENT"] = args.env
    files = config.env_files(environ, getattr(args, "config_dir", None))
    cfg = config.resolve(environ, files, mode)
    util.set_log_level(cfg["BACKUP_LOG_LEVEL"])
    if mode == "backup" and cfg["BACKUP_DOCKER_MODE"] == "broker" and not getattr(args, "direct_docker", False):
        sock = cfg["BACKUP_BROKER_SOCKET"] or "/run/storefront-backup-broker-%s.sock" % cfg["BACKUP_ENVIRONMENT"]
        shim = os.path.join(SCRIPTS_DIR, "shim")
        for target in (environ, os.environ):  # every child (backup-mongo.sh, rclone helpers, mongosh queries) sees the shim first
            target["PATH"] = "%s:%s" % (shim, target.get("PATH", "/usr/bin:/bin"))
            target["STOREFRONT_BACKUP_BROKER_SOCKET"] = sock
    return cfg, environ


def refuse_root():
    if os.getuid() == 0:
        raise BackupError("run backupctl as the dedicated non-root service account (root is not supported)")


def take_lock(cfg, name="ctl"):
    base = cfg["BACKUP_BASE_DIR"]
    lock_dir = os.path.join(base, ".locks")
    os.makedirs(lock_dir, mode=0o700, exist_ok=True)
    fd = os.open(os.path.join(lock_dir, "%s.%s.lock" % (cfg["BACKUP_ENVIRONMENT"], name)), os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(fd)
        return None
    os.set_inheritable(fd, True)
    util.LOCK_FDS = (fd,)
    return fd


def load_secrets(cfg, environ):
    path = dbbackup.secrets_path(cfg, environ)
    st = os.lstat(path)
    if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode) or st.st_uid != os.getuid() or st.st_mode & 0o077:
        raise BackupError("secrets file must be a regular file owned by the service user with no group/other access")
    out = {}
    for line in open(path):
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.rstrip("\n").split("=", 1)
            if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
                v = v[1:-1]
            out[k.strip()] = v
    for k in ("MONGO_BACKUP_USER", "MONGO_BACKUP_PASSWORD"):
        if not out.get(k):
            raise BackupError("%s missing from the secrets file" % k)
    util.add_redaction(out["MONGO_BACKUP_PASSWORD"])
    return out


# ---------------------------------------------------------------- preflight
def preflight(cfg, environ, offline=False):
    checks = []

    def chk(name, fn):
        try:
            fn()
            checks.append((name, "PASS", ""))
        except BackupError as exc:
            checks.append((name, "FAIL", sanitize(exc, 200)))
        except Exception as exc:  # unexpected = fail closed
            checks.append((name, "FAIL", sanitize("%s: %s" % (type(exc).__name__, exc), 200)))

    def need_tools():
        need = ["docker", "gpg", "rclone", "flock", "tar", "sha256sum"] + (["curl"] if cfg["BACKUP_IMAGES_ENABLED"] == "1" else [])
        missing = [t for t in need if not shutil.which(t)]
        if missing:
            raise BackupError("missing tools: " + ", ".join(missing))

    def private_file(path, what):
        st = os.lstat(path)
        if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
            raise BackupError("%s must be a regular file" % what)
        if st.st_mode & 0o077:
            raise BackupError("%s is accessible by group/other" % what)

    def base_dir():
        b = cfg["BACKUP_BASE_DIR"]
        if not os.path.isdir(b):
            raise BackupError("BACKUP_BASE_DIR does not exist (create it as the service user with mode 0700)")
        st = os.stat(b)
        if st.st_uid != os.getuid() or st.st_mode & 0o077:
            raise BackupError("BACKUP_BASE_DIR must be owned by the service user with mode 0700")
        free = dbbackup.free_kb(b)
        if free < int(cfg["MIN_FREE_KB"]):
            raise BackupError("free space %d KB is below MIN_FREE_KB" % free)

    def hook():
        h = cfg["BACKUP_ALERT_HOOK"]
        if h and os.path.exists(h) and not alert._hook_ok(h):
            raise BackupError("alert hook exists but is not trusted (root/service owner, not group/other writable, executable)")

    def container():
        rc, _, _ = util.run(["docker", "inspect", cfg["MONGO_CONTAINER"]], 60)
        if rc != 0:
            raise BackupError("MongoDB container %s is not available" % cfg["MONGO_CONTAINER"])

    chk("tools", need_tools)
    chk("base directory and free space", base_dir)
    chk("database secrets file", lambda: private_file(dbbackup.secrets_path(cfg, environ), "secrets file"))
    chk("rclone config permissions", lambda: private_file(cfg["RCLONE_CONFIG"], "RCLONE_CONFIG"))
    chk("GPG pinned public key, no private key on host", lambda: configarchive.check_recipient(cfg))
    chk("alert hook", hook)
    chk("MongoDB container", container)
    if not offline:
        for dest in state.DESTS:
            chk("destination reachable: " + dest, lambda d=dest: Remote(cfg, d).preflight())
    return checks


def print_checks(checks):
    for name, st, msg in checks:
        print("%-4s %s%s" % (st, name, (" - " + msg) if msg else ""))
    bad = [c for c in checks if c[1] != "PASS"]
    print("PREFLIGHT %s (%d checks, %d failed)" % ("FAIL" if bad else "PASS", len(checks), len(bad)))
    return not bad


# ---------------------------------------------------------------- status / watch
def status_doc(cfg, paths):
    recs = state.list_records(paths)
    recs.sort(key=lambda r: r["backup_id"], reverse=True)
    queue = state.queue_entries(paths)
    ok = [r for r in recs if r["status"] == "SUCCESS"]
    age_h = None
    if ok:
        age_h = round((utc_now() - retention.backup_time(ok[0]["backup_id"]).replace(tzinfo=utc_now().tzinfo)).total_seconds() / 3600, 1)
    free = dbbackup.free_kb(cfg["BACKUP_BASE_DIR"]) if os.path.isdir(cfg["BACKUP_BASE_DIR"]) else None
    return {"environment": cfg["BACKUP_ENVIRONMENT"], "generated_at_utc": utc_now_iso(),
            "latest": [{"backup_id": r["backup_id"], "status": r["status"], "reason": r["status_reason"],
                        "destinations": {d: ("VERIFIED" if state.dest_verified(r, d) else "NOT_VERIFIED") for d in state.DESTS}}
                       for r in recs[:10]],
            "latest_success_age_hours": age_h, "retry_queue": [{k: q.get(k) for k in ("backup_id", "destination", "state", "attempts", "next_attempt_at_utc", "last_error")} for q in queue],
            "free_kb": free, "retention_enabled": cfg["BACKUP_RETENTION_ENABLED"] == "1",
            "restore_proof_registered": retention.proof_valid(cfg, paths)}


def evaluate_alerts(cfg, paths):
    """Return the list of problems (kind, topic, message) and send alerts for them (cooldown applies)."""
    doc = status_doc(cfg, paths)
    problems = []
    now = utc_now()
    ok_age = doc["latest_success_age_hours"]
    good = max((r["backup_id"] for r in state.list_records(paths) if r["status"] == "SUCCESS"), default="")
    if ok_age is None or ok_age > int(cfg["BACKUP_ALERT_MISSING_HOURS"]):
        problems.append(("backup-missing", "latest", "no SUCCESS backup newer than %sh" % cfg["BACKUP_ALERT_MISSING_HOURS"]))
    for r in state.list_records(paths):
        if r["backup_id"] < good:
            continue  # a newer complete backup exists; an old failure is not a current problem
        if r["status"] in ("PARTIAL", "PENDING"):
            age_m = (now - parse_iso(r["created_at_utc"])).total_seconds() / 60
            if age_m > int(cfg["BACKUP_ALERT_PARTIAL_MINUTES"]):
                problems.append(("backup-partial", r["backup_id"], "%s for %d min: %s" % (r["status"], age_m, r["status_reason"])))
        if r["status"] == "FAILED":
            problems.append(("backup-failed", r["backup_id"], r["status_reason"]))
    q = [x for x in doc["retry_queue"]]
    if sum(1 for x in q if x["state"] == "ACTIVE") >= int(cfg["BACKUP_QUEUE_MAX_ENTRIES"]) * 0.8:
        problems.append(("backup-queue", "size", "retry queue is nearly full"))
    for x in q:
        if x["state"] == "EXHAUSTED" and x["backup_id"] > good:
            problems.append(("backup-upload-failed", "%s:%s" % (x["backup_id"], x["destination"]), "retries exhausted"))
    if doc["free_kb"] is not None:
        st = os.statvfs(cfg["BACKUP_BASE_DIR"])
        used = 100 - int(st.f_bavail * 100 / max(1, st.f_blocks))
        if doc["free_kb"] < int(cfg["BACKUP_WARN_FREE_KB"]) or used >= int(cfg["BACKUP_ALERT_DISK_PERCENT"]):
            problems.append(("backup-disk", "base", "disk used %d%%, free %d KB" % (used, doc["free_kb"])))
    if cfg["BACKUP_IMAGES_ENABLED"] == "1":
        last = (util.read_json(os.path.join(paths.images_dir, "state.json"), {}) or {}).get("last_run")
        if last:  # no run yet = the shop never had an image
            age_h = (now - parse_iso("%s-%s-%sT%s:%s:%sZ" % re.match(r"(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z", last["run_id"]).groups())).total_seconds() / 3600
            if last["status"] != "SUCCESS" or age_h > int(cfg["BACKUP_ALERT_MISSING_HOURS"]):
                problems.append(("backup-images", "latest", "last image backup is %s, %d h old" % (last["status"], age_h)))
    for kind, topic, msg in problems:
        alert.send(cfg, paths, kind, topic, msg)
    # Read by scripts/vps/monitor.sh. Fixed kinds only: no path, key or error text.
    util.write_json_atomic(os.path.join(paths.base, "state", paths.env + "-health.json"),
                           {"at_utc": utc_now_iso(), "problems": sorted({k for k, _, _ in problems})})
    if not any(k == "backup-missing" for k, _, _ in problems):
        alert.clear(paths, "backup-missing", "latest")
    return problems


# ---------------------------------------------------------------- commands
def cmd_run(args):
    cfg, environ = load_config(args)
    refuse_root()
    dbbackup.prepare_secrets(cfg, environ)
    fd = take_lock(cfg)
    if fd is None:
        log("warn", "another backupctl run is active for this environment")
        return EXIT_BUSY
    paths = state.Paths(cfg["BACKUP_BASE_DIR"], cfg["BACKUP_ENVIRONMENT"])
    paths.ensure()
    code = EXIT_OK
    checks = preflight(cfg, environ, offline=True)
    if not print_checks(checks):
        alert.send(cfg, paths, "backup-failed", "preflight", "preflight failed: " + sanitize("; ".join(c[0] for c in checks if c[1] != "PASS"), 80))
        return EXIT_FAIL
    secrets = load_secrets(cfg, environ)
    try:
        rec = dbbackup.run_local_backup(cfg, paths, environ, SCRIPTS_DIR)
        if cfg["BACKUP_CONFIG_ENABLED"] == "1":
            dbbackup.add_config_component(cfg, paths, rec, environ)
        res = dbbackup.upload_backup(cfg, paths, rec, SCRIPTS_DIR)
        print(json.dumps({"backup_id": rec["backup_id"], "results": res}, sort_keys=True))
        if res.get("overall") != "SUCCESS":
            code = EXIT_PARTIAL
    except BackupError as exc:
        log("error", sanitize(exc))
        alert.send(cfg, paths, "backup-failed", "run", sanitize(exc, 90))
        code = EXIT_FAIL
    for bid, dest, r in dbbackup.retry_due(cfg, paths, SCRIPTS_DIR):
        log("info", "retry %s %s -> %s" % (bid, dest, r))
    if cfg["BACKUP_IMAGES_ENABLED"] == "1":
        try:
            print(json.dumps({"images": images.run_images(cfg, paths, secrets)}, sort_keys=True))
        except BackupError as exc:
            alert.send(cfg, paths, "backup-images", "run", sanitize(exc, 90))
            code = code or EXIT_PARTIAL
    if cfg["BACKUP_RETENTION_ENABLED"] == "1":
        try:
            retention.run(cfg, paths, apply=True)
        except BackupError as exc:  # missing restore proof etc. must not fail a healthy backup run
            log("warn", "retention not applied: %s" % sanitize(exc))
    evaluate_alerts(cfg, paths)
    return code


def cmd_preflight(args):
    cfg, environ = load_config(args)
    dbbackup.prepare_secrets(cfg, environ)
    return EXIT_OK if print_checks(preflight(cfg, environ, args.offline)) else EXIT_FAIL


def cmd_backup(args):
    cfg, environ = load_config(args)
    refuse_root()
    dbbackup.prepare_secrets(cfg, environ)
    if take_lock(cfg) is None:
        return EXIT_BUSY
    paths = state.Paths(cfg["BACKUP_BASE_DIR"], cfg["BACKUP_ENVIRONMENT"])
    paths.ensure()
    rec = dbbackup.run_local_backup(cfg, paths, environ, SCRIPTS_DIR)
    if cfg["BACKUP_CONFIG_ENABLED"] == "1" and not args.no_config:
        dbbackup.add_config_component(cfg, paths, rec, environ)
    print("BACKUP_ID=%s STATUS=PENDING (local complete; run 'upload' to deliver)" % rec["backup_id"])
    return EXIT_OK


def _select(paths, bid):
    recs = state.list_records(paths)
    if bid:
        return state.load_record(paths, bid)
    pend = [r for r in recs if r["status"] in ("PENDING", "PARTIAL")]
    if not pend:
        raise BackupError("no PENDING/PARTIAL backup to process")
    return sorted(pend, key=lambda r: r["backup_id"])[-1]


def cmd_upload(args):
    cfg, environ = load_config(args)
    refuse_root()
    if take_lock(cfg) is None:
        return EXIT_BUSY
    paths = state.Paths(cfg["BACKUP_BASE_DIR"], cfg["BACKUP_ENVIRONMENT"])
    rec = _select(paths, args.backup_id)
    res = dbbackup.upload_backup(cfg, paths, rec, SCRIPTS_DIR)
    print(json.dumps({"backup_id": rec["backup_id"], "results": res}, sort_keys=True))
    return EXIT_OK if res.get("overall") == "SUCCESS" else EXIT_PARTIAL


def cmd_retry(args):
    cfg, environ = load_config(args)
    refuse_root()
    if take_lock(cfg) is None:
        return EXIT_BUSY
    paths = state.Paths(cfg["BACKUP_BASE_DIR"], cfg["BACKUP_ENVIRONMENT"])
    done = dbbackup.retry_due(cfg, paths, SCRIPTS_DIR)
    print(json.dumps([{"backup_id": b, "destination": d, "result": r} for b, d, r in done]))
    return EXIT_OK


def cmd_verify(args):
    cfg, environ = load_config(args)
    refuse_root()
    paths = state.Paths(cfg["BACKUP_BASE_DIR"], cfg["BACKUP_ENVIRONMENT"])
    rec = _select(paths, args.backup_id) if args.backup_id else sorted(state.list_records(paths), key=lambda r: r["backup_id"])[-1]
    rep = dbbackup.verify_backup(cfg, paths, rec["backup_id"], SCRIPTS_DIR, remote=args.remote)
    print(json.dumps(rep, sort_keys=True))
    return EXIT_OK if all(v == "VERIFIED" for v in rep["destinations"].values()) else EXIT_PARTIAL


def cmd_config(args):
    cfg, environ = load_config(args)
    refuse_root()
    if cfg["BACKUP_CONFIG_ENABLED"] != "1":
        raise BackupError("BACKUP_CONFIG_ENABLED is not 1")
    if take_lock(cfg) is None:
        return EXIT_BUSY
    paths = state.Paths(cfg["BACKUP_BASE_DIR"], cfg["BACKUP_ENVIRONMENT"])
    recs = [r for r in state.list_records(paths) if "config" not in r["components"] and not r.get("local_failures")]
    rec = state.load_record(paths, args.backup_id) if args.backup_id else (sorted(recs, key=lambda r: r["backup_id"])[-1] if recs else None)
    if rec is None:
        raise BackupError("no backup without a config component; run 'backup' first")
    if not dbbackup.add_config_component(cfg, paths, rec, environ):
        return EXIT_FAIL
    res = dbbackup.upload_backup(cfg, paths, rec, SCRIPTS_DIR)
    print(json.dumps({"backup_id": rec["backup_id"], "results": res}, sort_keys=True))
    return EXIT_OK if res.get("overall") == "SUCCESS" else EXIT_PARTIAL


def cmd_images(args):
    cfg, environ = load_config(args)
    refuse_root()
    if cfg["BACKUP_IMAGES_ENABLED"] != "1":
        raise BackupError("BACKUP_IMAGES_ENABLED is not 1")
    dbbackup.prepare_secrets(cfg, environ)
    if take_lock(cfg, "images") is None:
        return EXIT_BUSY
    paths = state.Paths(cfg["BACKUP_BASE_DIR"], cfg["BACKUP_ENVIRONMENT"])
    res = images.run_images(cfg, paths, load_secrets(cfg, environ))
    print(json.dumps(res, sort_keys=True))
    return EXIT_OK if res["status"] == "SUCCESS" else EXIT_PARTIAL


def cmd_config_seal(args):
    cfg, _ = load_config(args)  # runs as root in its own unit without network; see configarchive.seal
    if cfg["BACKUP_CONFIG_ENABLED"] != "1":
        raise BackupError("BACKUP_CONFIG_ENABLED is not 1")
    print(json.dumps({"sealed_files": configarchive.seal(cfg, args.out, args.public_key)}))
    return EXIT_OK


def cmd_images_restore(args):
    cfg, environ = load_config(args)
    refuse_root()
    dest = {"parspack": "parspack_cloud_storage", "gdrive": "google_drive"}[args.source]
    res = images.restore_images(cfg, dest, args.target)
    print(json.dumps(res, sort_keys=True))
    return EXIT_OK if res["result"] == "PASS" else EXIT_PARTIAL


def cmd_retention(args):
    cfg, environ = load_config(args)
    refuse_root()
    paths = state.Paths(cfg["BACKUP_BASE_DIR"], cfg["BACKUP_ENVIRONMENT"])
    if args.register_proof:
        retention.register_proof(cfg, paths, args.register_proof)
        print("restore proof registered")
        return EXIT_OK
    if take_lock(cfg) is None:
        return EXIT_BUSY
    res = retention.run(cfg, paths, apply=args.apply)
    out = {"mode": "APPLY" if args.apply else "DRY-RUN", "keep": res["plan"]["keep"], "delete_candidates": res["plan"]["delete"],
           "deleted": res["deleted"], "skipped_destinations": res["skipped_destinations"]}
    if cfg["BACKUP_IMAGES_ENABLED"] == "1":
        out["images_plan"] = images.retention_plan(cfg, paths)
    print(json.dumps(out, sort_keys=True, default=str))
    return EXIT_OK


def cmd_restore(args):
    cfg, environ = load_config(args, mode="restore")
    refuse_root()
    dest = {"parspack": "parspack_cloud_storage", "gdrive": "google_drive"}[args.source]
    rep = restore.restore(cfg, args.backup_id, dest, baseline_path=args.baseline, verify_images=args.verify_images,
                          report_path=args.report, base_dir=cfg["BACKUP_BASE_DIR"])
    print(json.dumps(rep, sort_keys=True, default=str))
    return EXIT_OK


def cmd_stats(args):
    cfg, environ = load_config(args, mode="restore" if args.container.startswith("restore-") else "backup")
    refuse_root()
    if not (args.container == cfg.get("MONGO_CONTAINER") or args.container.startswith("restore-")):
        raise BackupError("stats may only read the configured source container or a restore- target")
    uri = None
    if args.container == cfg.get("MONGO_CONTAINER"):  # live source has auth enabled: use the backup user's credential
        import urllib.parse
        dbbackup.prepare_secrets(cfg, environ)
        sec = load_secrets(cfg, environ)
        uri = "mongodb://%s:%s@%s/admin?replicaSet=%s&authSource=admin&serverSelectionTimeoutMS=8000" % (
            urllib.parse.quote(sec["MONGO_BACKUP_USER"], safe=""), urllib.parse.quote(sec["MONGO_BACKUP_PASSWORD"], safe=""),
            cfg["MONGO_HOSTS"], cfg["MONGO_RS"])
    util.write_json_atomic(args.output, restore.collect_stats(args.container, uri))
    print("baseline written to %s" % args.output)
    return EXIT_OK


def cmd_status(args):
    cfg, environ = load_config(args)
    paths = state.Paths(cfg["BACKUP_BASE_DIR"], cfg["BACKUP_ENVIRONMENT"])
    doc = status_doc(cfg, paths)
    if args.json:
        print(json.dumps(doc, indent=2, sort_keys=True))
    else:
        print("environment: %s | latest SUCCESS age: %s h | free: %s KB | retry queue: %d | retention enabled: %s"
              % (doc["environment"], doc["latest_success_age_hours"], doc["free_kb"], len(doc["retry_queue"]), doc["retention_enabled"]))
        for r in doc["latest"]:
            print("  %s %-8s pars=%s gdrive=%s  %s" % (r["backup_id"], r["status"], r["destinations"]["parspack_cloud_storage"],
                                                      r["destinations"]["google_drive"], r["reason"]))
    if args.check:
        return EXIT_FAIL if evaluate_alerts_quiet(cfg, paths) else EXIT_OK
    return EXIT_OK


def evaluate_alerts_quiet(cfg, paths):
    cfg2 = dict(cfg)
    cfg2["BACKUP_ALERT_HOOK"] = ""
    cfg2["BACKUP_ALERT_COOLDOWN_MINUTES"] = "0"
    return evaluate_alerts(cfg2, paths)


def cmd_watch(args):
    cfg, environ = load_config(args)
    refuse_root()
    fd = take_lock(cfg)
    if fd is None:
        log("info", "a run is active; watch skipped")
        return EXIT_OK
    paths = state.Paths(cfg["BACKUP_BASE_DIR"], cfg["BACKUP_ENVIRONMENT"])
    paths.ensure()
    for bid, dest, r in dbbackup.retry_due(cfg, paths, SCRIPTS_DIR):
        log("info", "retry %s %s -> %s" % (bid, dest, r))
    problems = evaluate_alerts(cfg, paths)
    return EXIT_FAIL if problems else EXIT_OK


def cmd_schema(args):
    if args.markdown:
        sys.stdout.write(config.reference_markdown())
    elif args.example:
        sys.stdout.write(config.example_text(None if args.example == "shared" else args.example))
    else:
        for v in config.load_schema():
            print("%-36s %-28s %-8s default=%s" % (v.name, v.type, "required" if v.required else "optional", v.default or "-"))
    return EXIT_OK


SECRETS_TEMPLATE = "# Private credential file (mode 0600, owner = service user). Fill in on the server; never commit.\nMONGO_BACKUP_USER=CHANGE_ME\nMONGO_BACKUP_PASSWORD=CHANGE_ME\n"
RCLONE_TEMPLATE = """# rclone.conf TEMPLATE (mode 0600). Placeholders only. Create the real file on the server.
[parspack]
type = s3
provider = Other
access_key_id = CHANGE_ME
secret_access_key = CHANGE_ME
endpoint = CHANGE_ME
acl = private

# Google Drive needs an OAuth token: run `rclone config` on a trusted machine, then copy ONLY the resulting section here.
[gdrive]
type = drive
scope = drive.file
token = CHANGE_ME
"""


def cmd_setup(args):
    """Writes templates into a directory the operator names. It never touches /etc, never overwrites, never creates real credentials."""
    out = os.path.abspath(args.output_dir)
    os.makedirs(out, mode=0o755, exist_ok=True)
    files = {"backup.env": config.example_text(None), "backup-production.env": config.example_text("production"),
             "backup-staging.env": config.example_text("staging")}
    secret_files = {"backup-mongo.env.template": SECRETS_TEMPLATE, "rclone.conf.template": RCLONE_TEMPLATE}
    for name, text in list(files.items()) + list(secret_files.items()):
        p = os.path.join(out, name)
        if os.path.exists(p):
            print("SKIP (exists, not overwritten): %s" % p)
            continue
        fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600 if name in secret_files else 0o644)
        with os.fdopen(fd, "w") as f:
            f.write(text)
        print("WROTE %s" % p)
    print("Next: edit the CHANGE_ME values, review docs/PHASE10-BACKUP-RUNBOOK-INSTALL.md, then run 'backupctl.sh preflight'. Nothing was installed or enabled.")
    return EXIT_OK


def main(argv=None):
    ap = argparse.ArgumentParser(prog="backupctl.sh", description="Phase 10.2 backup orchestrator")
    ap.add_argument("--env", choices=("production", "staging"))
    ap.add_argument("--config-dir", help="directory with backup.env and backup-<env>.env (default /etc/storefront)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("preflight"); s.add_argument("--offline", action="store_true"); s.set_defaults(fn=cmd_preflight)
    s = sub.add_parser("backup"); s.add_argument("--no-config", action="store_true"); s.set_defaults(fn=cmd_backup)
    s = sub.add_parser("upload"); s.add_argument("--backup-id"); s.set_defaults(fn=cmd_upload)
    s = sub.add_parser("retry"); s.set_defaults(fn=cmd_retry)
    s = sub.add_parser("verify"); s.add_argument("--backup-id"); s.add_argument("--remote", action="store_true"); s.set_defaults(fn=cmd_verify)
    s = sub.add_parser("images"); s.set_defaults(fn=cmd_images)
    s = sub.add_parser("config-seal"); s.add_argument("--out", required=True); s.add_argument("--public-key", required=True)
    s.set_defaults(fn=cmd_config_seal)
    s = sub.add_parser("images-restore"); s.add_argument("--from", dest="source", choices=("parspack", "gdrive"), required=True)
    s.add_argument("--target", required=True); s.set_defaults(fn=cmd_images_restore)
    s = sub.add_parser("config"); s.add_argument("--backup-id"); s.set_defaults(fn=cmd_config)
    s = sub.add_parser("retention")
    g = s.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true"); g.add_argument("--apply", action="store_true")
    g.add_argument("--register-proof", metavar="RESTORE_REPORT.json")
    s.set_defaults(fn=cmd_retention)
    s = sub.add_parser("restore")
    s.add_argument("--backup-id", required=True); s.add_argument("--from", dest="source", choices=("parspack", "gdrive"), required=True)
    s.add_argument("--baseline"); s.add_argument("--verify-images", type=int, default=0); s.add_argument("--report")
    s.set_defaults(fn=cmd_restore)
    s = sub.add_parser("status"); s.add_argument("--json", action="store_true"); s.add_argument("--check", action="store_true"); s.set_defaults(fn=cmd_status)
    s = sub.add_parser("run"); s.set_defaults(fn=cmd_run)
    s = sub.add_parser("watch"); s.set_defaults(fn=cmd_watch)
    s = sub.add_parser("stats"); s.set_defaults(direct_docker=True); s.add_argument("--container", required=True); s.add_argument("--output", required=True); s.set_defaults(fn=cmd_stats)
    s = sub.add_parser("setup"); s.add_argument("--output-dir", required=True); s.set_defaults(fn=cmd_setup)
    s = sub.add_parser("schema"); s.add_argument("--markdown", action="store_true"); s.add_argument("--example", choices=("shared", "production", "staging")); s.set_defaults(fn=cmd_schema)
    args = ap.parse_args(argv)
    try:
        return args.fn(args)
    except BackupError as exc:
        sys.stderr.write("ERROR: %s\n" % sanitize(exc, 500))
        return EXIT_FAIL
    except Exception as exc:  # fail closed without a traceback (a traceback could expose argument/secret context)
        sys.stderr.write("ERROR: unexpected %s: %s\n" % (type(exc).__name__, sanitize(exc, 300)))
        return EXIT_FAIL


if __name__ == "__main__":
    sys.exit(main())
