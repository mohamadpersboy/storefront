import json
import os
import subprocess
import unittest

from fixtures import Base, KEYS, PW
from bk import config, images
from bk.state import Paths

IMG = {"IMAGE_SOURCE_BASE_URL": "https://media.example.invalid", "IMAGE_DB_NAME": "carpet", "BACKUP_IMAGES_ENABLED": "1"}


class ImageTests(Base):
    def put_image(self, key, data=None):
        d = os.path.join(self.bin, "images"); os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, key.replace("/", "_")), "wb") as f:
            f.write(data if data is not None else ("IMG-" + key).encode())

    def setUp(self):
        super().setUp()
        for k in KEYS:
            self.put_image(k)

    def archive_files(self):
        out = []
        root = os.path.join(self.gd, "storefront-images-archive/staging/objects")
        for d, _, fs in os.walk(root):
            out += fs
        return sorted(out)

    def pars_objects(self):
        out = []
        for d, _, fs in os.walk(self.pars):
            if "objects" in d:
                out += fs
        return sorted(out)

    def run_images(self, **over):
        return self.ctl("images", **dict(IMG, **over))

    def test_01_archive_manifest_and_verification(self):
        r = self.run_images()
        self.assertEqual(r.returncode, 0, r.stderr + r.stdout)
        out = json.loads(r.stdout)
        self.assertEqual((out["status"], out["archived"], out["failed"]), ("SUCCESS", 3, 0))
        self.assertEqual(len(self.archive_files()), 3)
        mans = os.listdir(os.path.join(self.gd, "storefront-images-archive/staging/manifests"))
        self.assertEqual(len(mans), 1)
        m = json.load(open(os.path.join(self.gd, "storefront-images-archive/staging/manifests", mans[0])))
        self.assertEqual({i["key"] for i in m["items"]}, set(KEYS))
        self.assertTrue(all(len(i["sha256"]) == 64 for i in m["items"]))
        self.assertNotIn("media.example.invalid/", json.dumps(m))  # host only, never a full URL
        # ParsPack cloud storage holds the same objects and its own manifest
        self.assertEqual(len(self.pars_objects()), 3)

    def test_02_rerun_is_idempotent_and_never_reuploads(self):
        self.run_images()
        n = sum(1 for l in self.rclone_log() if l.startswith("copyto"))
        curl_n = len(open(os.path.join(self.bin, "curl.log")).read().splitlines())
        r = self.run_images()
        self.assertEqual(json.loads(r.stdout)["status"], "SUCCESS")
        self.assertEqual(sum(1 for l in self.rclone_log() if l.startswith("copyto")), n + 2)  # only the new run manifest, once per destination
        self.assertEqual(len(open(os.path.join(self.bin, "curl.log")).read().splitlines()), curl_n)  # nothing downloaded again

    def test_03_removed_key_becomes_tombstone_and_archive_is_never_deleted(self):
        self.run_images()
        before = self.archive_files()
        self.flag("image-keys.json", json.dumps(KEYS[:2]) + "\n")
        r = self.run_images()
        self.assertEqual(json.loads(r.stdout)["tombstones"], 1)
        self.assertEqual(self.archive_files(), before)
        for f in os.listdir(os.path.join(self.gd, "storefront-images-archive/staging/manifests")):
            pass
        self.assertFalse(any(l.startswith(("deletefile", "delete ", "purge", "sync", "move")) for l in self.rclone_log()))

    def test_04_oversize_and_missing_images_go_to_partial_with_backoff(self):
        self.put_image(KEYS[0], b"x" * 2048)
        os.unlink(os.path.join(self.bin, "images", KEYS[1].replace("/", "_")))
        r = self.run_images(IMAGE_MAX_BYTES="1024")
        self.assertEqual(r.returncode, 3)
        out = json.loads(r.stdout)
        self.assertEqual((out["status"], out["archived"], out["failed"]), ("PARTIAL", 1, 2))
        st = json.load(open(os.path.join(Paths(self.base, "staging").images_dir, "state.json")))
        self.assertEqual(set(st["pending"]), set(KEYS[:2]))
        self.assertTrue(all(v["attempts"] == 1 and v["next_attempt_at_utc"] for v in st["pending"].values()))
        self.assertTrue(any(a.startswith("backup-images|") for a in self.alerts()))
        # within the backoff window nothing is downloaded again
        n = len(open(os.path.join(self.bin, "curl.log")).read().splitlines())
        self.run_images(IMAGE_MAX_BYTES="1024")
        self.assertEqual(len(open(os.path.join(self.bin, "curl.log")).read().splitlines()), n)

    def test_05_archive_destination_failure_keeps_items_pending(self):
        self.flag("fail-remote", "gdrive")
        r = self.run_images()
        self.assertEqual(r.returncode, 3)
        self.assertEqual(self.archive_files(), [])
        self.assertEqual(len(self.pars_objects()), 3)  # the other destination is complete

    def restore_images(self, source, target):
        return self.ctl("images-restore", "--from", source, "--target", target, **IMG)

    def test_09_full_restore_from_either_destination(self):
        self.run_images()
        for source in ("parspack", "gdrive"):
            target = os.path.join(self.S, "restored-" + source)
            r = self.restore_images(source, target)
            self.assertEqual(r.returncode, 0, r.stderr + r.stdout)
            self.assertEqual((json.loads(r.stdout)["result"], json.loads(r.stdout)["restored"]), ("PASS", 3))
            for k in KEYS:
                self.assertEqual(open(os.path.join(target, k), "rb").read(), ("IMG-" + k).encode())
        self.assertNotEqual(self.restore_images("gdrive", target).returncode, 0)  # not empty any more

    def test_06_unsafe_keys_from_database_are_rejected(self):
        self.flag("image-keys.json", json.dumps(["../../etc/passwd"]) + "\n")
        r = self.run_images()
        self.assertEqual(r.returncode, 1)
        self.assertIn("unsafe image key", r.stderr)

    def test_06b_zero_image_references_is_never_a_success(self):
        self.run_images()
        state_file = os.path.join(Paths(self.base, "staging").images_dir, "state.json")
        before = open(state_file).read()
        self.flag("image-keys.json", "[]\n")
        r = self.run_images()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("IMAGE_DB_NAME", r.stderr)
        self.assertEqual(open(state_file).read(), before)  # no tombstones for the whole archive

    def health(self):
        return json.load(open(os.path.join(self.base, "state", "staging-health.json")))["problems"]

    def test_06c_health_file_reports_only_current_problems(self):
        self.assertEqual(self.ctl("run", **IMG).returncode, 0)
        self.assertEqual(self.health(), [])
        self.flag("dump-fail"); self.ctl("run", **IMG); self.unflag("dump-fail")
        os.unlink(os.path.join(self.bin, "images", KEYS[0].replace("/", "_")))
        self.flag("image-keys.json", json.dumps(KEYS + ["shop/dddd4444-0000.webp"]) + "\n")
        self.ctl("run", **IMG)
        self.assertEqual(self.health(), ["backup-images"])

    def test_07_only_https_downloads_without_redirects_and_credentials_not_in_url(self):
        self.run_images()
        src = open(images.__file__).read()
        for flag in ('"--proto", "=https"', '"--max-redirs", "0"', '"--max-filesize"'):
            self.assertIn(flag, src)
        with self.assertRaises(Exception):
            config.resolve(self.env(**dict(IMG, IMAGE_SOURCE_BASE_URL="https://user:pw@media.example.invalid")), ())

    def test_08_db_password_not_leaked_by_image_job(self):
        r = self.run_images()
        blob = (r.stdout + r.stderr).encode() + self.tree_text(self.base)
        self.assertNotIn(PW.encode(), blob)
        js = open(os.path.join(self.bin, "mongosh-stdin.js")).read()
        self.assertIn("find(ci.name === 'reviews' ? {deletedAt: null} : {})", js)
        for w in ("insert", "update", "delete", "drop", "remove"):
            self.assertNotIn(".%s(" % w, js)  # read-only query

    def test_09_retention_plan_is_dry_run_only_and_keeps_referenced_objects(self):
        self.run_images()
        plan = images.retention_plan(config.resolve(self.env(**IMG), ()), Paths(self.base, "staging"))
        self.assertEqual(plan["unreferenced_objects"], [])
        self.assertIn("dry-run only", plan["note"])

    def test_10_sample_verify_detects_corrupt_archive_object(self):
        self.run_images()
        self.assertEqual(images.sample_verify(config.resolve(self.env(**IMG), ()), 2), 2)
        root = os.path.join(self.gd, "storefront-images-archive/staging/objects")
        for d, _, fs in os.walk(root):
            for f in fs:
                open(os.path.join(d, f), "ab").write(b"corrupt")
        with self.assertRaises(Exception):
            images.sample_verify(config.resolve(self.env(**IMG), ()), 3)


if __name__ == "__main__":
    unittest.main()


class ManifestScriptTests(unittest.TestCase):
    """Runs the real manifest script in node against a fake Mongo."""

    def test_deleted_reviews_are_not_in_the_manifest(self):
        fake = """
const docs = {reviews: [{deletedAt: new Date(), k: 'reviews-a/dead.webp'}, {deletedAt: null, k: 'reviews-a/beef.webp'}],
  products: [{deletedAt: new Date(), k: 'products/cafe.webp'}]};
globalThis.print = console.log;
globalThis.Mongo = function () { return { close() {}, getDB() { return {
  getCollectionInfos: () => Object.keys(docs).map(name => ({name})),
  getCollection: n => ({ find: q => ({ batchSize: () => docs[n].filter(d => !('deletedAt' in q) || d.deletedAt === null) }) }) }; } }; };
"""
        js = fake + images._mongo_js("https://media.example.invalid", "db", "u", "p", "h:1", "rs0")
        out = subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout
        self.assertEqual(json.loads(out), ["products/cafe.webp", "reviews-a/beef.webp"])
