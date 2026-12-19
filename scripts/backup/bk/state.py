"""Per-backup remote state, durable retry queue and the overall-status rule.

The local backup directory written by backup-mongo.sh is NEVER modified (it is covered by SHA256SUMS and
verify-local-backup.sh). All mutable remote state lives next to it under state/ and queue/.
"""
import glob
import os

from .util import BackupError, parse_iso, read_json, utc_now, utc_now_iso, write_json_atomic

DESTS = ("parspack_cloud_storage", "google_drive")
DB_FILES = ("mongo.archive.gz.gpg", "manifest.json", "databases.json", "status.json", "SHA256SUMS")
CONFIG_FILES = ("config.tar.gpg", "config-manifest.json", "SHA256SUMS")
COMPONENT_FILES = {"db": DB_FILES, "config": CONFIG_FILES}
STATUSES = ("PENDING", "PARTIAL", "SUCCESS", "FAILED")


class Paths:
    def __init__(self, base, env):
        self.base, self.env = base, env
        self.state_dir = os.path.join(base, "state", env)
        self.queue_dir = os.path.join(base, "queue", env)
        self.audit_dir = os.path.join(base, "audit", env)
        self.config_dir = os.path.join(base, "config-archives", env)
        self.alert_file = os.path.join(base, "state", env + "-alerts.json")
        self.proof_file = os.path.join(base, "state", env + "-restore-proof.json")
        self.images_dir = os.path.join(base, "images", env)
        self.backups_dir = os.path.join(base, env)

    def state_file(self, bid):
        return os.path.join(self.state_dir, bid + ".json")

    def queue_file(self, bid, dest):
        return os.path.join(self.queue_dir, "%s.%s.json" % (bid, dest))

    def ensure(self):
        for d in (self.state_dir, self.queue_dir, self.audit_dir, self.config_dir, self.images_dir):
            os.makedirs(d, mode=0o700, exist_ok=True)


def new_record(env, bid, local_dir, components):
    return {"schema_version": 1, "environment": env, "backup_id": bid, "local_dir": local_dir,
            "created_at_utc": utc_now_iso(), "status": "PENDING", "status_reason": "uploads not finished",
            "components": {c: {"local": "COMPLETE", "dir": d, "destinations": {x: {"status": "PENDING", "files": {}} for x in DESTS}}
                           for c, d in components.items()},
            "local_failures": []}


def load_record(paths, bid):
    rec = read_json(paths.state_file(bid))
    if rec is None:
        raise BackupError("no state record for backup %s" % bid)
    if rec.get("environment") != paths.env:
        raise BackupError("state record belongs to another environment")
    return rec


def list_records(paths):
    out = []
    for p in sorted(glob.glob(os.path.join(paths.state_dir, "*.json"))):
        if p.endswith("-alerts.json") or p.endswith("-restore-proof.json"):
            continue
        rec = read_json(p)
        if rec and rec.get("environment") == paths.env and "backup_id" in rec:
            out.append(rec)
    return out


def dest_verified(rec, dest):
    comps = rec["components"]
    return bool(comps) and all(c["destinations"][dest]["status"] == "VERIFIED" for c in comps.values())


def compute_status(rec, queue_by_dest):
    """SUCCESS only if local is complete, no local failure, and EVERY required component is VERIFIED at BOTH destinations."""
    if rec.get("local_failures"):
        return "FAILED", "local step failed: " + "; ".join(rec["local_failures"])[:200]
    v = {d: dest_verified(rec, d) for d in DESTS}
    if all(v.values()):
        return "SUCCESS", "all components verified at both destinations"
    exhausted = {d for d in DESTS if queue_by_dest.get(d, {}).get("state") == "EXHAUSTED"}
    if any(v.values()):
        other = [d for d in DESTS if not v[d]][0]
        return "PARTIAL", "%s not verified (%s)" % (other, "retries exhausted" if other in exhausted else "pending or retrying")
    if len(exhausted) == len(DESTS):
        return "FAILED", "retries exhausted at both destinations"
    return "PENDING", "no destination verified yet"


def refresh_status(paths, rec):
    q = {d: read_json(paths.queue_file(rec["backup_id"], d)) or {} for d in DESTS}
    st, why = compute_status(rec, q)
    rec["status"], rec["status_reason"], rec["status_updated_at_utc"] = st, why, utc_now_iso()
    write_json_atomic(paths.state_file(rec["backup_id"]), rec)
    return st


def save_record(paths, rec):
    write_json_atomic(paths.state_file(rec["backup_id"]), rec)


# ------------------------------------------------------------------ retry queue
def backoff_seconds(cfg, attempts):
    base, cap = int(cfg["BACKUP_RETRY_BASE_SECONDS"]), int(cfg["BACKUP_RETRY_MAX_SECONDS"])
    return min(cap, base * (2 ** max(0, attempts - 1)))


def queue_entries(paths):
    out = []
    for p in sorted(glob.glob(os.path.join(paths.queue_dir, "*.json"))):
        q = read_json(p)
        if q:
            out.append(q)
    return out


def active_queue_count(paths):
    return sum(1 for q in queue_entries(paths) if q.get("state") == "ACTIVE")


def record_failure(paths, cfg, bid, dest, error):
    """Create/advance the durable queue record for ONE destination (idempotent: one file per backup+destination)."""
    path = paths.queue_file(bid, dest)
    q = read_json(path) or {"backup_id": bid, "destination": dest, "environment": paths.env, "attempts": 0,
                            "first_failed_at_utc": utc_now_iso(), "state": "ACTIVE"}
    q["attempts"] = int(q["attempts"]) + 1
    q["last_error"] = str(error)[:300]
    q["last_attempt_at_utc"] = utc_now_iso()
    age_h = (utc_now() - parse_iso(q["first_failed_at_utc"])).total_seconds() / 3600
    if q["attempts"] >= int(cfg["BACKUP_RETRY_MAX_ATTEMPTS"]) or age_h > int(cfg["BACKUP_RETRY_MAX_AGE_HOURS"]):
        q["state"] = "EXHAUSTED"
        q["next_attempt_at_utc"] = None
    else:
        q["state"] = "ACTIVE"
        from datetime import timedelta
        q["next_attempt_at_utc"] = (utc_now() + timedelta(seconds=backoff_seconds(cfg, q["attempts"]))).strftime("%Y-%m-%dT%H:%M:%SZ")
    write_json_atomic(path, q)
    return q


def clear_queue(paths, bid, dest):
    try:
        os.unlink(paths.queue_file(bid, dest))
    except FileNotFoundError:
        pass


def due(q, now=None):
    if q.get("state") != "ACTIVE" or not q.get("next_attempt_at_utc"):
        return False
    return parse_iso(q["next_attempt_at_utc"]) <= (now or utc_now())


def local_size_bytes(rec):
    total = 0
    for c in rec["components"].values():
        d = c.get("dir")
        if d and os.path.isdir(d):
            for f in os.listdir(d):
                try:
                    total += os.path.getsize(os.path.join(d, f))
                except OSError:
                    pass
    return total
