"""Restore into a FRESH, ISOLATED MongoDB container only. Manual command; never called from a timer.

Code-enforced limits: explicit isolated target (name allowlist + label + empty + no published ports + no shared
network/volume with the live container), no --drop anywhere, SHA-256 verified BEFORE decryption, decryption with a
separate recovery keyring, plaintext only inside a pipe, PASS only after data/index validation.
"""
import json
import os
import re
import shutil
import subprocess
import tempfile

from .remote import Remote
from . import util
from .util import BackupError, log, read_json, run, sanitize, sha256_file, utc_now_iso, write_json_atomic

TARGET_RE = re.compile(r"^restore-[A-Za-z0-9_.-]+$")
FORBIDDEN_WORDS = ("staging", "production", "prod", "live", "storefront-mongo")
LABEL = "com.storefront.restore-target"
SYSTEM_DBS = ("admin", "config", "local")


def _docker_json(args):
    rc, out, err = run(["docker"] + args, 60)
    if rc != 0:
        raise BackupError("docker %s failed: %s" % (args[0], sanitize(err.decode("utf-8", "replace"), 150)))
    return json.loads(out.decode())


def guard_target(cfg, name):
    """Fail closed on any doubt. Called before ANY write to the target."""
    if not name:
        raise BackupError("BACKUP_RESTORE_CONTAINER is not configured: restore needs an explicit isolated target")
    if not TARGET_RE.match(name) or any(w in name.lower() for w in FORBIDDEN_WORDS):
        raise BackupError("restore target name is not an allowed isolated name")
    live = cfg.get("MONGO_CONTAINER", "")
    if name == live:
        raise BackupError("restore target equals the live backup source container")
    info = _docker_json(["inspect", name])
    if len(info) != 1:
        raise BackupError("restore target container not found")
    c = info[0]
    if not c["State"].get("Running"):
        raise BackupError("restore target container is not running")
    if c["Config"].get("Labels", {}).get(LABEL) != "isolated":
        raise BackupError("restore target lacks the label %s=isolated" % LABEL)
    for port, binds in (c["NetworkSettings"].get("Ports") or {}).items():
        if binds:
            raise BackupError("restore target publishes a host port; refused")
    live_nets, live_vols = set(), set()
    if live:
        try:
            lc = _docker_json(["inspect", live])[0]
            live_nets = set(lc["NetworkSettings"]["Networks"])
            live_vols = {m.get("Name") or m.get("Source") for m in lc.get("Mounts", [])}
        except BackupError:
            pass  # live container not on this machine: nothing shared
    if live_nets & set(c["NetworkSettings"]["Networks"]):
        raise BackupError("restore target shares a Docker network with the live container")
    if live_vols & {m.get("Name") or m.get("Source") for m in c.get("Mounts", [])}:
        raise BackupError("restore target shares a volume with the live container")


STATS_JS = """
const c = new Mongo(@URI@);
const adm = c.getDB('admin');
const out = {};
adm.runCommand({listDatabases: 1, nameOnly: true}).databases.forEach(x => {
  if (x.name === 'local') return;
  const d = c.getDB(x.name); out[x.name] = {};
  if (['admin', 'config', 'local'].includes(x.name)) return;
  d.getCollectionInfos({type: 'collection'}).forEach(ci => {
    const col = d.getCollection(ci.name);
    out[x.name][ci.name] = {count: col.countDocuments({}), indexes: col.getIndexes().map(i => i.name).sort(),
                            sample: col.findOne({}, {_id: 1}) !== null};
  });
});
print(JSON.stringify(out)); c.close();
"""


def collect_stats(container, uri=None):
    """uri is None for an isolated no-auth restore target; for an authenticated live source the URI (with the backup
    user's credential) travels on stdin only, never in argv."""
    script = STATS_JS.replace("@URI@", json.dumps(uri or "mongodb://127.0.0.1:27017/"))
    rc, out, err = run(["docker", "exec", "-i", container, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"], 1800,
                       input_bytes=script.encode())
    if rc != 0:
        raise BackupError("statistics query failed: %s" % sanitize(err.decode("utf-8", "replace"), 150))
    for line in reversed(out.decode().strip().splitlines()):
        try:
            return json.loads(line)
        except ValueError:
            continue
    raise BackupError("statistics query returned no data")


def target_is_empty(container):
    stats = collect_stats(container)
    return all(not cols for db, cols in stats.items() if db not in SYSTEM_DBS)


def validate(stats, inventory, baseline):
    problems = []
    for db in inventory:
        if db in SYSTEM_DBS:
            continue
        if db not in stats or not stats[db]:
            problems.append("database %s missing or empty after restore" % db)
    for db, cols in stats.items():
        if db in SYSTEM_DBS:
            continue
        for cn, cs in cols.items():
            if "_id_" not in cs["indexes"]:
                problems.append("%s.%s has no _id index" % (db, cn))
            if cs["count"] > 0 and not cs["sample"]:
                problems.append("%s.%s sample read failed" % (db, cn))
    compared = False
    if baseline is not None:
        compared = True
        for db, cols in baseline.items():
            if db in SYSTEM_DBS:
                continue
            for cn, bs in cols.items():
                got = stats.get(db, {}).get(cn)
                if got is None:
                    problems.append("%s.%s missing" % (db, cn))
                    continue
                if got["count"] != bs["count"]:
                    problems.append("%s.%s count %d != baseline %d" % (db, cn, got["count"], bs["count"]))
                if sorted(got["indexes"]) != sorted(bs["indexes"]):
                    problems.append("%s.%s indexes differ from baseline" % (db, cn))
        for db, cols in stats.items():
            if db in SYSTEM_DBS:
                continue
            for cn in cols:
                if cn not in baseline.get(db, {}):
                    problems.append("%s.%s is not in the baseline" % (db, cn))
    return problems, compared


def restore(cfg, bid, dest, baseline_path=None, verify_images=0, report_path=None, base_dir=None):
    gnupg = cfg["BACKUP_RESTORE_GNUPGHOME"]
    if not gnupg or not os.path.isdir(gnupg):
        raise BackupError("BACKUP_RESTORE_GNUPGHOME (recovery keyring) is required for restore")
    target = cfg["BACKUP_RESTORE_CONTAINER"]
    guard_target(cfg, target)
    if not target_is_empty(target):
        raise BackupError("restore target is not empty; only a fresh MongoDB is allowed")
    remote = Remote(cfg, dest)
    rel_dir = "db/%s/%s/%s/%s" % (bid[0:4], bid[4:6], bid[6:8], bid)
    work = tempfile.mkdtemp(prefix=".restore-", dir=base_dir or cfg["BACKUP_BASE_DIR"])
    os.chmod(work, 0o700)
    report = {"result": "FAIL", "backup_id": bid, "environment": None, "source_destination": dest, "started_at_utc": utc_now_iso(),
              "baseline_compared": False, "steps": []}
    try:
        names = ("manifest.json", "databases.json", "status.json", "SHA256SUMS", "mongo.archive.gz.gpg")
        listing = remote.list_dir(rel_dir)
        for n in names:
            if n not in listing:
                raise BackupError("artifact %s is missing at the source destination" % n)
        st = os.statvfs(work)
        if st.f_bavail * st.f_frsize < listing["mongo.archive.gz.gpg"] + int(cfg["MIN_FREE_KB"]) * 1024:
            raise BackupError("not enough free disk space for the encrypted archive")
        for n in names:
            remote.fetch_file("%s/%s" % (rel_dir, n), os.path.join(work, n))
        report["steps"].append("downloaded from %s" % dest)
        # --- SHA-256 BEFORE decryption
        sums = {}
        for line in open(os.path.join(work, "SHA256SUMS")):
            h, n = line.split()
            sums[n.lstrip("*")] = h
        for n in ("mongo.archive.gz.gpg", "manifest.json", "databases.json", "status.json"):
            if sums.get(n) != sha256_file(os.path.join(work, n)):
                raise BackupError("SHA-256 mismatch for %s; nothing was decrypted" % n)
        manifest = json.load(open(os.path.join(work, "manifest.json")))
        art = [a for a in manifest["artifacts"] if a["file"] == "mongo.archive.gz.gpg"][0]
        if art["sha256"] != sums["mongo.archive.gz.gpg"] or manifest["backup_id"] != bid:
            raise BackupError("manifest does not match the downloaded archive")
        if manifest["local_result"] != "LOCAL_COMPLETE" or manifest["encryption"]["status"] != "ENCRYPTED":
            raise BackupError("manifest does not describe a complete encrypted backup")
        report["environment"] = manifest["environment"]
        if manifest["environment"] != cfg["BACKUP_ENVIRONMENT"]:
            raise BackupError("backup belongs to another environment than the configured one")
        report["steps"].append("sha256 verified before decryption")
        inventory = json.load(open(os.path.join(work, "databases.json")))
        # --- recovery key must exist in the separate keyring
        env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "GNUPGHOME": gnupg, "HOME": os.environ.get("HOME", "")}
        rc, out, _ = run(["gpg", "--batch", "--no-tty", "--with-colons", "--list-secret-keys", manifest["encryption"]["recipient_fingerprint"]], 60, env=env)
        if rc != 0 or b"sec" not in out:
            raise BackupError("the recovery private key for the recorded recipient is not available in BACKUP_RESTORE_GNUPGHOME")
        # --- decrypt -> mongorestore, plaintext only in the pipe. NEVER --drop.
        dec = subprocess.Popen(["gpg", "--batch", "--no-tty", "--decrypt", os.path.join(work, "mongo.archive.gz.gpg")], env=env,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True, pass_fds=util.LOCK_FDS)
        res = subprocess.Popen(["docker", "exec", "-i", target, "mongorestore", "--archive", "--gzip", "--oplogReplay"],
                               stdin=dec.stdout, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True, pass_fds=util.LOCK_FDS)
        dec.stdout.close()
        try:
            _, rerr = res.communicate(timeout=int(cfg["BACKUP_DUMP_TIMEOUT_SECONDS"]))
            derr = dec.stderr.read()
            drc = dec.wait(timeout=60)
        except subprocess.TimeoutExpired:
            res.kill()
            dec.kill()
            raise BackupError("restore timed out")
        if drc != 0 or res.returncode != 0:
            raise BackupError("decrypt/restore failed (gpg %d, mongorestore %d): %s" % (drc, res.returncode, sanitize((rerr + derr).decode("utf-8", "replace")[-250:])))
        report["steps"].append("mongorestore --archive --gzip --oplogReplay completed")
        stats = collect_stats(target)
        baseline = read_json(baseline_path) if baseline_path else None
        problems, compared = validate(stats, inventory, baseline)
        report["baseline_compared"] = compared
        report["summary"] = {db: {"collections": len(c), "documents": sum(x["count"] for x in c.values())} for db, c in stats.items()}
        if problems:
            raise BackupError("validation failed: " + "; ".join(problems)[:400])
        if verify_images:
            from . import images
            report["images_checked"] = images.sample_verify(cfg, int(verify_images), dest)
        report["result"] = "PASS" if compared else "PASS_STRUCTURAL"
        report["note"] = "" if compared else "no baseline: counts were not compared; retention proof requires a full PASS"
    except BackupError as exc:
        report["error"] = sanitize(exc, 300)
        raise
    finally:
        report["finished_at_utc"] = utc_now_iso()
        shutil.rmtree(work, ignore_errors=True)
        if report_path:
            write_json_atomic(report_path, report)
    return report
