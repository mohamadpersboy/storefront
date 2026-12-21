"""Image archive: DB-derived manifest -> HTTPS download -> size/SHA-256 -> Google Drive (content-addressed, append-only).

Nothing is ever deleted from ParsPack (the source) or from the archive by the daily job. Objects are stored under
their SHA-256 and uploaded with --immutable, so an existing object can never be overwritten. Removed images are
recorded as tombstones in the next run manifest, never by deleting archive data. Orphan files on ParsPack (files with
no DB record) cannot be listed over HTTPS and are therefore NOT detected (documented limitation).
"""
import concurrent.futures
import json
import os
import re
import shutil
import tempfile
import urllib.parse

from . import alert
from .remote import Remote
from .state import backoff_seconds
from .util import (BackupError, add_redaction, log, parse_iso, read_json, run, sanitize, sha256_file, utc_now, utc_now_iso,
                   write_json_atomic)

KEY_RE = re.compile(r"^[a-z0-9-]+/[a-f0-9-]+\.webp$")


def _root(cfg):
    return "%s/%s" % (cfg["IMAGE_ARCHIVE_ROOT"], cfg["BACKUP_ENVIRONMENT"])


def archive_remote(cfg):
    return Remote(cfg, "google_drive", root=_root(cfg))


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
    run_id = utc_now().strftime("%Y%m%dT%H%M%SZ")
    remote = archive_remote(cfg)
    tmpdir = tempfile.mkdtemp(prefix=".dl-", dir=paths.images_dir)
    os.chmod(tmpdir, 0o700)
    shard_cache = {}

    def shard(sha):
        if sha[:2] not in shard_cache:
            shard_cache[sha[:2]] = remote.list_dir("objects/%s" % sha[:2])
        return shard_cache[sha[:2]]

    items, failed = [], []
    now = utc_now()
    try:
        todo = []
        for k in keys:
            pend = state["pending"].get(k)
            if pend and pend.get("next_attempt_at_utc") and parse_iso(pend["next_attempt_at_utc"]) > now:
                failed.append({"key": k, "error": "waiting for retry backoff"})
                continue
            known = state["known"].get(k)
            if known:
                items.append({"key": k, "sha256": known["sha256"], "size": known["size"], "status": "ARCHIVED"})
            else:
                todo.append(k)

        with concurrent.futures.ThreadPoolExecutor(max_workers=int(cfg["IMAGE_MAX_CONCURRENCY"])) as ex:
            futs = {ex.submit(download, cfg, k, tmpdir): k for k in todo}
            results = {}
            for fu in concurrent.futures.as_completed(futs):
                k = futs[fu]
                try:
                    results[k] = fu.result()
                except BackupError as exc:
                    failed.append({"key": k, "error": sanitize(exc, 160)})
                    attempts = int(state["pending"].get(k, {}).get("attempts", 0)) + 1
                    from datetime import timedelta
                    state["pending"][k] = {"attempts": attempts, "last_error": sanitize(exc, 160),
                                           "next_attempt_at_utc": (now + timedelta(seconds=backoff_seconds(cfg, attempts))).strftime("%Y-%m-%dT%H:%M:%SZ")}
        for k in sorted(results):
            path, size, sha = results[k]
            try:
                rel = object_rel(sha)
                listing = shard(sha)
                if sha not in listing:
                    remote.upload_file(path, rel)
                    shard_cache.pop(sha[:2], None)
                remote.verify_file(rel, size, sha)
                state["known"][k] = {"sha256": sha, "size": size, "archived_at_utc": utc_now_iso()}
                state["pending"].pop(k, None)
                items.append({"key": k, "sha256": sha, "size": size, "status": "ARCHIVED"})
            except BackupError as exc:
                failed.append({"key": k, "error": sanitize(exc, 160)})
                attempts = int(state["pending"].get(k, {}).get("attempts", 0)) + 1
                from datetime import timedelta
                state["pending"][k] = {"attempts": attempts, "last_error": sanitize(exc, 160),
                                       "next_attempt_at_utc": (now + timedelta(seconds=backoff_seconds(cfg, attempts))).strftime("%Y-%m-%dT%H:%M:%SZ")}
            finally:
                os.unlink(path)
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)
    previous = set(state.get("known_keys", []))
    removed = sorted(previous - set(keys))
    status = "SUCCESS" if not failed else "PARTIAL"
    manifest = {"schema_version": 1, "run_id": run_id, "environment": cfg["BACKUP_ENVIRONMENT"], "created_at_utc": utc_now_iso(),
                "source_base_url_host": urllib.parse.urlparse(cfg["IMAGE_SOURCE_BASE_URL"]).netloc,
                "status": status, "items": sorted(items, key=lambda x: x["key"]), "failed": sorted(failed, key=lambda x: x["key"]),
                "tombstones": removed,
                "note": "tombstones only record that a key is no longer referenced; archived objects are never deleted by this job"}
    mpath = os.path.join(paths.images_dir, "run-%s.json" % run_id)
    write_json_atomic(mpath, manifest)
    rel = "manifests/%s.json" % run_id
    try:
        remote.upload_file(mpath, rel)
        remote.verify_file(rel, os.path.getsize(mpath), sha256_file(mpath))
        state["last_run"] = {"run_id": run_id, "status": status, "manifest_verified": True}
        state["known_keys"] = sorted(keys)
    except BackupError as exc:
        state["last_run"] = {"run_id": run_id, "status": "PARTIAL", "manifest_verified": False, "error": sanitize(exc, 160)}
        failed.append({"key": "(run manifest)", "error": sanitize(exc, 160)})
        status = "PARTIAL"
    write_json_atomic(state_path, state)
    if failed:
        alert.send(cfg, paths, "backup-images", cfg["BACKUP_ENVIRONMENT"], "%d image item(s) pending/failed" % len(failed))
    else:
        alert.clear(paths, "backup-images", cfg["BACKUP_ENVIRONMENT"])
    return {"run_id": run_id, "status": status, "archived": len(items), "failed": len(failed), "tombstones": len(removed)}


def sample_verify(cfg, count):
    """Restore-time check: download N random archived objects and compare SHA-256 with the latest SUCCESS manifest."""
    import random
    remote = archive_remote(cfg)
    names = sorted(n for n in remote.list_dir("manifests"))
    ok_manifests = []
    for n in reversed(names):
        doc = json.loads(remote.cat_bytes("manifests/" + n).decode())
        if doc.get("status") == "SUCCESS" and doc.get("items"):
            ok_manifests.append(doc)
            break
    if not ok_manifests:
        raise BackupError("no SUCCESS image manifest with items found in the archive")
    items = ok_manifests[0]["items"]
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
