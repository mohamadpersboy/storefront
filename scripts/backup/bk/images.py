"""Image archive: DB-derived manifest -> HTTPS download -> size/SHA-256 -> ParsPack cloud storage AND Google Drive.

The source is the site's own media host (files on the VPS disk). Nothing is ever deleted from either archive by
this job. Objects are stored under their SHA-256 and uploaded with --immutable, so an existing object is never
overwritten. Each destination gets its own run manifest that lists only what is verified THERE, so either one can
restore alone. Removed images are recorded as tombstones. Orphan files (no DB record) are not archived.
"""
import concurrent.futures
import json
import os
import re
import shutil
import tempfile
import urllib.parse
from datetime import timedelta

from . import alert
from .remote import Remote
from .state import DESTS, backoff_seconds
from .util import (BackupError, add_redaction, log, parse_iso, read_json, run, sanitize, sha256_file, utc_now, utc_now_iso,
                   write_json_atomic)

KEY_RE = re.compile(r"^[a-z0-9-]+/[a-f0-9-]+\.webp$")


def _root(cfg):
    return "%s/%s" % (cfg["IMAGE_ARCHIVE_ROOT"], cfg["BACKUP_ENVIRONMENT"])


def archive_remote(cfg, dest):
    if dest == "parspack_cloud_storage":
        root = "%s/%s/%s" % (cfg["PARSPACK_BUCKET"], cfg["PARSPACK_PREFIX"], _root(cfg))
    else:
        root = _root(cfg)
    return Remote(cfg, dest, root=root)


def _have(entry):
    """Destinations that hold a known object. State written before ParsPack was added means Google Drive only."""
    return set(entry.get("destinations", ["google_drive"]))


# ---------------------------------------------------------------- manifest from the database (read-only)
def _mongo_js(base_url, db_name, user, password, hosts, rs):
    uri = "mongodb://%s:%s@%s/admin?replicaSet=%s&authSource=admin&serverSelectionTimeoutMS=8000" % (
        urllib.parse.quote(user, safe=""), urllib.parse.quote(password, safe=""), hosts, rs)
    return """
const c = new Mongo(%s);
const d = c.getDB(%s);
const base = %s;
const keyRe = /^[a-z0-9-]+\\/[a-f0-9-]+\\.webp$/;
const found = new Set();
function scan(v, depth) {
  if (depth > 12 || v === null || v === undefined) return;
  if (typeof v === 'string') {
    if (keyRe.test(v)) found.add(v);
    let i = v.indexOf(base + '/');
    while (i !== -1) {
      const rest = v.slice(i + base.length + 1);
      const m = rest.match(/^([a-z0-9-]+\\/[a-f0-9-]+\\.webp)/);
      if (m) found.add(m[1]);
      i = v.indexOf(base + '/', i + 1);
    }
  } else if (Array.isArray(v)) { v.forEach(x => scan(x, depth + 1)); }
  else if (typeof v === 'object') { for (const k of Object.keys(v)) scan(v[k], depth + 1); }
}
d.getCollectionInfos({type: 'collection'}, {nameOnly: true}).forEach(ci => {
  d.getCollection(ci.name).find(ci.name === 'reviews' ? {deletedAt: null} : {}).batchSize(500).forEach(doc => scan(doc, 0));
});
print(JSON.stringify(Array.from(found).sort())); c.close();
""" % (json.dumps(uri), json.dumps(db_name), json.dumps(base_url.rstrip("/")))


def collect_keys(cfg, secrets):
    user, password = secrets["MONGO_BACKUP_USER"], secrets["MONGO_BACKUP_PASSWORD"]
    add_redaction(password)
    js = _mongo_js(cfg["IMAGE_SOURCE_BASE_URL"], cfg["IMAGE_DB_NAME"], user, password, cfg["MONGO_HOSTS"], cfg["MONGO_RS"])
    rc, out, err = run(["docker", "exec", "-i", cfg["MONGO_CONTAINER"], "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"],
                       1800, input_bytes=js.encode())
    if rc != 0:
        raise BackupError("image manifest query failed: %s" % sanitize(err.decode("utf-8", "replace")))
    for line in reversed(out.decode().strip().splitlines()):
        try:
            keys = json.loads(line)
        except ValueError:
            continue
        if isinstance(keys, list) and all(isinstance(k, str) for k in keys):
            bad = [k for k in keys if not KEY_RE.match(k)]
            if bad:
                raise BackupError("manifest contains an unsafe image key")
            return keys
    raise BackupError("image manifest query returned no key list")


# ---------------------------------------------------------------- download with limits
def download(cfg, key, tmpdir):
    url = cfg["IMAGE_SOURCE_BASE_URL"].rstrip("/") + "/" + key
    dest = os.path.join(tmpdir, re.sub(r"[^a-z0-9.-]", "_", key))
    maxb = int(cfg["IMAGE_MAX_BYTES"])
    rc, out, err = run(["curl", "--fail", "--silent", "--show-error", "--proto", "=https", "--tlsv1.2", "--max-redirs", "0",
                        "--max-time", cfg["IMAGE_DOWNLOAD_TIMEOUT_SECONDS"], "--max-filesize", str(maxb),
                        "--output", dest, url], int(cfg["IMAGE_DOWNLOAD_TIMEOUT_SECONDS"]) + 15)
    if rc != 0:
        raise BackupError("download of %s failed (curl %d): %s" % (key, rc, sanitize(err.decode("utf-8", "replace"), 120)))
    size = os.path.getsize(dest) if os.path.exists(dest) else 0
    if size == 0 or size > maxb:
        raise BackupError("download of %s has an invalid size (%d bytes)" % (key, size))
    return dest, size, sha256_file(dest)


def object_rel(sha):
    return "objects/%s/%s" % (sha[:2], sha)


# ---------------------------------------------------------------- run
def run_images(cfg, paths, secrets):
    paths.ensure()
    state_path = os.path.join(paths.images_dir, "state.json")
    state = read_json(state_path, {"schema_version": 1, "known": {}, "pending": {}, "last_run": None, "known_keys": []})
    keys = collect_keys(cfg, secrets)
    if not keys:
        # A wrong IMAGE_DB_NAME looks exactly like an empty shop: never report it as a good backup.
        raise BackupError("no image reference found in database %s: check IMAGE_DB_NAME (or the shop has no images yet)"
                          % cfg["IMAGE_DB_NAME"])
    run_id = utc_now().strftime("%Y%m%dT%H%M%SZ")
    remotes = {d: archive_remote(cfg, d) for d in DESTS}
    tmpdir = tempfile.mkdtemp(prefix=".dl-", dir=paths.images_dir)
    os.chmod(tmpdir, 0o700)
    shard_cache = {}

    def store(dest, path, size, sha):
        cache_key = (dest, sha[:2])
        if cache_key not in shard_cache:
            shard_cache[cache_key] = remotes[dest].list_dir("objects/%s" % sha[:2])
        if sha not in shard_cache[cache_key]:
            remotes[dest].upload_file(path, object_rel(sha))
            shard_cache.pop(cache_key, None)
        remotes[dest].verify_file(object_rel(sha), size, sha)

    errors = {}
    now = utc_now()

    def fail(key, exc):
        errors[key] = sanitize(exc, 160)
        attempts = int(state["pending"].get(key, {}).get("attempts", 0)) + 1
        due = now + timedelta(seconds=backoff_seconds(cfg, attempts))
        state["pending"][key] = {"attempts": attempts, "last_error": errors[key],
                                 "next_attempt_at_utc": due.strftime("%Y-%m-%dT%H:%M:%SZ")}

    try:
        todo = []
        for k in keys:
            if k in state["known"] and _have(state["known"][k]) >= set(DESTS):
                continue
            pend = state["pending"].get(k)
            if pend and pend.get("next_attempt_at_utc") and parse_iso(pend["next_attempt_at_utc"]) > now:
                errors[k] = "waiting for retry backoff"
                continue
            todo.append(k)

        with concurrent.futures.ThreadPoolExecutor(max_workers=int(cfg["IMAGE_MAX_CONCURRENCY"])) as ex:
            futs = {ex.submit(download, cfg, k, tmpdir): k for k in todo}
            results = {}
            for fu in concurrent.futures.as_completed(futs):
                try:
                    results[futs[fu]] = fu.result()
                except BackupError as exc:
                    fail(futs[fu], exc)
        for k in sorted(results):
            path, size, sha = results[k]
            known = state["known"].get(k)
            have = _have(known) if known and known["sha256"] == sha else set()
            problem = None
            # One destination failing (for example no international network) never blocks the other.
            for dest in DESTS:
                if dest in have:
                    continue
                try:
                    store(dest, path, size, sha)
                    have.add(dest)
                except BackupError as exc:
                    problem = exc
            if have:
                state["known"][k] = {"sha256": sha, "size": size, "archived_at_utc": utc_now_iso(),
                                     "destinations": sorted(have)}
            if problem:
                fail(k, problem)
            else:
                state["pending"].pop(k, None)
            os.unlink(path)
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)

    def listed(dests):
        out = []
        for k in keys:
            entry = state["known"].get(k)
            if entry and _have(entry) & set(dests):
                out.append({"key": k, "sha256": entry["sha256"], "size": entry["size"], "status": "ARCHIVED"})
        return out

    removed = sorted(set(state.get("known_keys", [])) - set(keys))

    def manifest_for(items, failed):
        return {"schema_version": 1, "run_id": run_id, "environment": cfg["BACKUP_ENVIRONMENT"],
                "created_at_utc": utc_now_iso(),
                "source_base_url_host": urllib.parse.urlparse(cfg["IMAGE_SOURCE_BASE_URL"]).netloc,
                "status": "SUCCESS" if not failed else "PARTIAL", "items": items, "failed": failed,
                "tombstones": removed,
                "note": "tombstones only record that a key is no longer referenced; archived objects are never deleted by this job"}

    verified = True
    for dest in DESTS:
        items = listed([dest])
        there = {i["key"] for i in items}
        failed = [{"key": k, "error": errors.get(k, "not archived at this destination")} for k in keys if k not in there]
        dpath = os.path.join(paths.images_dir, "dest-%s.json" % dest)
        write_json_atomic(dpath, manifest_for(items, failed))
        rel = "manifests/%s.json" % run_id
        try:
            remotes[dest].upload_file(dpath, rel)
            remotes[dest].verify_file(rel, os.path.getsize(dpath), sha256_file(dpath))
        except BackupError as exc:
            verified = False
            errors.setdefault("(run manifest)", sanitize(exc, 160))
    failed = [{"key": k, "error": errors[k]} for k in sorted(errors)]
    status = "SUCCESS" if not failed else "PARTIAL"
    write_json_atomic(os.path.join(paths.images_dir, "run-%s.json" % run_id), manifest_for(listed(DESTS), failed))
    state["last_run"] = {"run_id": run_id, "status": status, "manifest_verified": verified}
    if verified:
        state["known_keys"] = sorted(keys)
    write_json_atomic(state_path, state)
    if failed:
        alert.send(cfg, paths, "backup-images", cfg["BACKUP_ENVIRONMENT"], "%d image item(s) pending/failed" % len(failed))
    else:
        alert.clear(paths, "backup-images", cfg["BACKUP_ENVIRONMENT"])
    archived = sum(1 for k in keys if k in state["known"] and _have(state["known"][k]) >= set(DESTS))
    return {"run_id": run_id, "status": status, "archived": archived, "failed": len(failed), "tombstones": len(removed)}


def latest_manifest(remote, success_only=False):
    for name in sorted(remote.list_dir("manifests"), reverse=True):
        doc = json.loads(remote.cat_bytes("manifests/" + name).decode())
        if doc.get("items") and (not success_only or doc.get("status") == "SUCCESS"):
            return doc
    raise BackupError("no usable image manifest found in the archive")


def restore_images(cfg, dest, target):
    """Full restore into a NEW or EMPTY directory, verifying size and SHA-256 of every file."""
    target = os.path.abspath(target)
    if os.path.exists(target) and os.listdir(target):
        raise BackupError("restore target must be a new or empty directory")
    remote = archive_remote(cfg, dest)
    doc = latest_manifest(remote)
    os.makedirs(target, exist_ok=True)
    os.chmod(target, 0o755)
    bad = []
    for item in doc["items"]:
        key = item["key"]
        if not KEY_RE.match(key):
            raise BackupError("manifest contains an unsafe image key")
        path = os.path.join(target, key)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        os.chmod(os.path.dirname(path), 0o755)
        try:
            remote.fetch_file(object_rel(item["sha256"]), path)
            if os.path.getsize(path) != item["size"] or sha256_file(path) != item["sha256"]:
                raise BackupError("checksum mismatch")
            os.chmod(path, 0o644)
        except (BackupError, OSError):
            bad.append(key)
            if os.path.exists(path):
                os.unlink(path)
    complete = not bad and not doc.get("failed")
    return {"result": "PASS" if complete else "INCOMPLETE", "manifest": doc["run_id"], "restored": len(doc["items"]) - len(bad),
            "failed_verification": bad, "missing_from_backup": [f["key"] for f in doc.get("failed", [])]}


def sample_verify(cfg, count, dest="google_drive"):
    """Restore-time check: download N random archived objects and compare SHA-256 with the latest SUCCESS manifest."""
    import random
    remote = archive_remote(cfg, dest)
    items = latest_manifest(remote, success_only=True)["items"]
    picked = random.sample(items, min(count, len(items)))
    checked = 0
    for it in picked:
        digest, size = remote.download_hash(object_rel(it["sha256"]))
        if digest != it["sha256"] or size != it["size"]:
            raise BackupError("archived image %s does not match its manifest checksum" % it["key"])
        checked += 1
    return checked


# ---------------------------------------------------------------- independent retention (plan; apply is explicit)
def retention_plan(cfg, paths):
    from .retention import select_keep
    mans = []
    for fn in os.listdir(paths.images_dir):
        m = re.fullmatch(r"run-([0-9]{8}T[0-9]{6}Z)\.json", fn)
        if m:
            doc = read_json(os.path.join(paths.images_dir, fn))
            mans.append((m.group(1), doc))
    ok_ids = [rid for rid, d in mans if d.get("status") == "SUCCESS"]
    keep_ids = select_keep([r + "-x" for r in ok_ids], int(cfg["BACKUP_RETENTION_DAILY"]), int(cfg["BACKUP_RETENTION_WEEKLY"]),
                           int(cfg["BACKUP_RETENTION_MONTHLY"]))
    keep_runs = {k[:-2] for k in keep_ids}
    # Manifests that are not SUCCESS are always retained (they document gaps). Objects referenced by ANY retained manifest stay.
    retained = {rid: d for rid, d in mans if rid in keep_runs or d.get("status") != "SUCCESS"}
    referenced = {it["sha256"] for d in retained.values() for it in d["items"]}
    all_hashes = {it["sha256"] for _, d in mans for it in d["items"]}
    grace = int(cfg["BACKUP_IMAGES_RETENTION_GRACE_DAYS"])
    unreferenced = sorted(all_hashes - referenced)
    return {"keep_manifests": sorted(retained), "drop_manifests": sorted(set(r for r, _ in mans) - set(retained)),
            "unreferenced_objects": unreferenced, "grace_days": grace,
            "note": "dry-run only: images retention --apply is intentionally not implemented in 10.2; objects are never deleted automatically"}
