"""Retention: 7 daily / 4 weekly / 3 monthly. Dry-run by default; deletes only with Enable + proof + --apply.

Rules enforced in code: only overall-SUCCESS backups are eligible; the latest healthy backup is never deleted;
a destination that cannot prove its retained copies is skipped entirely; every delete is audited (intent + result);
a stop file halts the run; database retention is independent of the images retention (images.py).
"""
import datetime
import os

from . import alert
from .remote import Remote
from .state import COMPONENT_FILES, DESTS, Paths, dest_verified, list_records, save_record
from .util import BackupError, append_jsonl, log, read_json, sanitize, utc_now_iso, write_json_atomic


def backup_time(bid):
    return datetime.datetime.strptime(bid[:16], "%Y%m%dT%H%M%SZ")


def select_keep(ids, daily, weekly, monthly):
    """ids: backup ids (all overall-SUCCESS, not retired). Returns the set to keep."""
    if not ids:
        return set()
    by_day = {}
    for bid in sorted(ids):
        by_day[backup_time(bid).date()] = bid  # sorted ascending: last assignment = latest of that UTC day
    days = sorted(by_day, reverse=True)
    keep = {by_day[d] for d in days[:daily]}
    reps_asc = [by_day[d] for d in sorted(by_day)]
    weeks, months = {}, {}
    for bid in reps_asc:  # ascending, so setdefault keeps the FIRST daily backup of the period
        t = backup_time(bid).date()
        weeks.setdefault(t.isocalendar()[:2], bid)
        months.setdefault((t.year, t.month), bid)
    for k in sorted(weeks, reverse=True)[:weekly]:
        keep.add(weeks[k])
    for k in sorted(months, reverse=True)[:monthly]:
        keep.add(months[k])
    keep.add(max(ids))  # the latest healthy backup is always kept
    return keep


def _retired(rec, where):
    return where in rec.get("retention", {}).get("deleted", {})


def plan(cfg, paths):
    recs = [r for r in list_records(paths) if r["status"] == "SUCCESS"]
    live = [r for r in recs if not all(_retired(r, w) for w in ("local",) + DESTS)]
    keep = select_keep([r["backup_id"] for r in live], int(cfg["BACKUP_RETENTION_DAILY"]),
                       int(cfg["BACKUP_RETENTION_WEEKLY"]), int(cfg["BACKUP_RETENTION_MONTHLY"]))
    items = []
    for r in live:
        if r["backup_id"] in keep:
            continue
        for where in ("local",) + DESTS:
            if not _retired(r, where):
                items.append((r["backup_id"], where))
    return {"keep": sorted(keep), "delete": items, "eligible_backups": len(live)}


def proof_valid(cfg, paths):
    proof = read_json(paths.proof_file)
    if not proof or proof.get("result") != "PASS" or not proof.get("baseline_compared"):
        return False
    return proof.get("environment") == cfg["BACKUP_ENVIRONMENT"]


def register_proof(cfg, paths, report_file):
    rep = read_json(report_file)
    if not rep or rep.get("result") != "PASS" or not rep.get("baseline_compared") or rep.get("environment") != cfg["BACKUP_ENVIRONMENT"]:
        raise BackupError("restore report is not a full PASS (counts and indexes compared to a baseline) for this environment")
    recs = {r["backup_id"]: r for r in list_records(paths)}
    if recs.get(rep.get("backup_id"), {}).get("status") != "SUCCESS":
        raise BackupError("restore report refers to a backup that is not an overall-SUCCESS backup here")
    write_json_atomic(paths.proof_file, {"result": "PASS", "baseline_compared": True, "environment": cfg["BACKUP_ENVIRONMENT"],
                                         "backup_id": rep["backup_id"], "restored_from": rep.get("source_destination"),
                                         "registered_at_utc": utc_now_iso()})


def run(cfg, paths, apply=False):
    p = plan(cfg, paths)
    log("info", "retention plan: keep %d, delete-candidates %d (apply=%s)" % (len(p["keep"]), len(p["delete"]), apply))
    result = {"plan": p, "applied": False, "deleted": [], "skipped_destinations": {}}
    if not apply:
        return result
    if cfg["BACKUP_RETENTION_ENABLED"] != "1":
        raise BackupError("retention --apply refused: BACKUP_RETENTION_ENABLED is not 1")
    if not proof_valid(cfg, paths):
        raise BackupError("retention --apply refused: no registered successful restore proof for this environment")
    recs = {r["backup_id"]: r for r in list_records(paths)}
    stop = os.path.join(paths.base, "state", cfg["BACKUP_ENVIRONMENT"] + "-retention.stop")
    audit = os.path.join(paths.audit_dir, "retention-%s.jsonl" % utc_now_iso().replace(":", ""))
    result["applied"] = True
    keep_ids = p["keep"]
    for dest in DESTS:
        todo = [b for b, w in p["delete"] if w == dest]
        if not todo:
            continue
        remote = Remote(cfg, dest)
        try:  # prove the retained copies first; any doubt blocks deletion at this destination only
            from .dbbackup import remote_dir
            for kid in keep_ids:
                kr = recs[kid]
                for comp, cinfo in kr["components"].items():
                    d = cinfo["destinations"][dest]
                    if d["status"] != "VERIFIED":
                        raise BackupError("retained backup %s is not verified at %s" % (kid, dest))
                    listing = remote.list_dir(remote_dir(kr, comp))
                    for name, meta in d["files"].items():
                        if listing.get(name) != meta["size"]:
                            raise BackupError("retained copy %s/%s is missing or has a different size" % (kid, name))
        except BackupError as exc:
            result["skipped_destinations"][dest] = sanitize(exc, 200)
            alert.send(cfg, paths, "backup-retention", dest, "retention skipped at %s: %s" % (dest, sanitize(exc, 80)))
            continue
        for bid in todo:
            if os.path.exists(stop):
                raise BackupError("retention stopped by stop file")
            _delete_remote(cfg, paths, remote, recs[bid], dest, audit, result)
    for bid, where in p["delete"]:
        if where != "local":
            continue
        if os.path.exists(stop):
            raise BackupError("retention stopped by stop file")
        _delete_local(paths, recs[bid], audit, result)
    return result


def _mark(paths, rec, where):
    rec.setdefault("retention", {}).setdefault("deleted", {})[where] = utc_now_iso()
    save_record(paths, rec)


def _delete_remote(cfg, paths, remote, rec, dest, audit, result):
    from .dbbackup import remote_dir
    bid = rec["backup_id"]
    for comp in rec["components"]:
        base = remote_dir(rec, comp)
        names = [n for n in COMPONENT_FILES[comp] if n in remote.list_dir(base)]
        for name in names:
            append_jsonl(audit, {"ts": utc_now_iso(), "event": "delete-intent", "destination": dest, "backup_id": bid, "path": "%s/%s" % (base, name), "reason": "outside 7/4/3 keep set"})
            remote.delete_file("%s/%s" % (base, name))
            append_jsonl(audit, {"ts": utc_now_iso(), "event": "delete-done", "destination": dest, "backup_id": bid, "path": "%s/%s" % (base, name)})
            result["deleted"].append((bid, dest, name))
    _mark(paths, rec, dest)


def _delete_local(paths, rec, audit, result):
    import shutil
    bid = rec["backup_id"]
    root = os.path.realpath(paths.base)
    for comp, cinfo in rec["components"].items():
        d = os.path.realpath(cinfo["dir"])
        if not d.startswith(root + os.sep) or not os.path.isdir(d):
            continue
        append_jsonl(audit, {"ts": utc_now_iso(), "event": "delete-intent", "destination": "local", "backup_id": bid, "path": d, "reason": "outside 7/4/3 keep set"})
        shutil.rmtree(d)
        append_jsonl(audit, {"ts": utc_now_iso(), "event": "delete-done", "destination": "local", "backup_id": bid, "path": d})
        result["deleted"].append((bid, "local", comp))
    _mark(paths, rec, "local")
