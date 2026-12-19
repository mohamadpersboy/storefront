import json
import os
import unittest

from fixtures import Base
from bk import state

STATS = {"admin": {}, "carpet": {"orders": {"count": 3, "indexes": ["_id_", "user_1"], "sample": True},
                                 "users": {"count": 2, "indexes": ["_id_"], "sample": True}}}


def inspect_doc(running=True, label="isolated", ports=None, nets=("restore-net",), vols=("restore-vol",)):
    return json.dumps([{"State": {"Running": running}, "Config": {"Labels": {"com.storefront.restore-target": label} if label else {}},
                        "NetworkSettings": {"Ports": ports or {"27017/tcp": None}, "Networks": {n: {} for n in nets}},
                        "Mounts": [{"Name": v} for v in vols]}])


class RestoreTests(Base):
    TARGET = "restore-test1"

    def setUp(self):
        super().setUp()
        self.flag("restore-stats.json", json.dumps(STATS))
        self.flag("inspect-%s.json" % self.TARGET, inspect_doc())
        self.flag("inspect-staging-mongo.json", inspect_doc(label=None, nets=("live-net",), vols=("live-vol",)))
        self.assertEqual(self.ctl("run").returncode, 0, self.last.stderr)
        self.bid = state.list_records(self.paths())[0]["backup_id"]
        self.report = os.path.join(self.S, "report.json")

    def restore(self, source="gdrive", extra=(), **over):
        e = {"BACKUP_RESTORE_CONTAINER": self.TARGET, "BACKUP_RESTORE_GNUPGHOME": self.full}
        e.update(over)
        return self.ctl("restore", "--backup-id", self.bid, "--from", source, "--report", self.report, *extra, **e)

    def restored_calls(self):
        p = os.path.join(self.bin, "restore-calls.log")
        return open(p).read().splitlines() if os.path.exists(p) else []

    def baseline(self, doc=STATS):
        p = os.path.join(self.S, "baseline.json"); json.dump(doc, open(p, "w")); return p

    def test_01_structural_pass_without_baseline_is_not_a_full_pass(self):
        r = self.restore()
        self.assertEqual(r.returncode, 0, r.stderr + r.stdout)
        rep = json.load(open(self.report))
        self.assertEqual(rep["result"], "PASS_STRUCTURAL")
        self.assertFalse(rep["baseline_compared"])
        self.assertEqual(open(os.path.join(self.bin, "restored.bin")).read(), "SYNTHETIC-MONGO-ARCHIVE-0\n")  # decrypted in the pipe
        for a in open(os.path.join(self.bin, "docker-args.log")).read().splitlines():
            self.assertNotIn("--drop", a)
        self.assertTrue(any("mongorestore --archive --gzip --oplogReplay" in a for a in open(os.path.join(self.bin, "docker-args.log")).read().splitlines()))
        # no plaintext/encrypted work files left behind
        self.assertEqual([f for f in os.listdir(self.base) if f.startswith(".restore-")], [])

    def test_02_full_pass_with_matching_baseline_from_either_destination(self):
        for src in ("gdrive", "parspack"):
            for f in ("restored.bin", "restore-calls.log"):
                try:
                    os.unlink(os.path.join(self.bin, f))
                except FileNotFoundError:
                    pass
            r = self.restore(src, ("--baseline", self.baseline()))
            self.assertEqual(r.returncode, 0, r.stderr)
            rep = json.load(open(self.report))
            self.assertEqual((rep["result"], rep["baseline_compared"], rep["source_destination"]), ("PASS", True, {"gdrive": "google_drive", "parspack": "parspack_cloud_storage"}[src]))

    def test_03_baseline_mismatch_fails(self):
        bad = json.loads(json.dumps(STATS)); bad["carpet"]["orders"]["count"] = 4
        r = self.restore(extra=("--baseline", self.baseline(bad)))
        self.assertEqual(r.returncode, 1)
        self.assertIn("count 3 != baseline 4", r.stderr)
        self.assertEqual(json.load(open(self.report))["result"], "FAIL")

    def test_04_missing_index_or_database_fails(self):
        bad = json.loads(json.dumps(STATS)); bad["carpet"]["users"]["indexes"] = []
        self.flag("restore-stats.json", json.dumps(bad))
        r = self.restore()
        self.assertEqual(r.returncode, 1)
        self.assertIn("_id index", r.stderr)
        self.flag("restore-stats.json", json.dumps({"admin": {}}))
        self.assertEqual(self.restore().returncode, 1)

    def test_05_tampered_remote_archive_stops_before_decryption(self):
        for d, _, fs in os.walk(self.gd):
            for f in fs:
                if f == "mongo.archive.gz.gpg":
                    open(os.path.join(d, f), "ab").write(b"x")
        r = self.restore("gdrive")
        self.assertEqual(r.returncode, 1)
        self.assertIn("SHA-256 mismatch", r.stderr)
        self.assertEqual(self.restored_calls(), [])
        self.assertEqual(self.restore("parspack").returncode, 0)  # the other destination is intact

    def test_06_isolation_guards(self):
        cases = [("no label", dict(label=None), "label"), ("not running", dict(running=False), "not running"),
                 ("published port", dict(ports={"27017/tcp": [{"HostPort": "27017"}]}), "publishes a host port"),
                 ("shared network", dict(nets=("live-net",)), "shares a Docker network"),
                 ("shared volume", dict(vols=("live-vol",)), "shares a volume")]
        for name, kw, frag in cases:
            self.flag("inspect-%s.json" % self.TARGET, inspect_doc(**kw))
            r = self.restore()
            self.assertEqual(r.returncode, 1, name)
            self.assertIn(frag, r.stderr, name)
        self.assertEqual(self.restored_calls(), [])

    def test_07_dangerous_target_names_refused(self):
        for name in ("restore-staging-copy", "restore-production", "restore-prod-1", "restore-live", "storefront-mongo", "staging-mongo", "mongo"):
            r = self.restore(BACKUP_RESTORE_CONTAINER=name)
            self.assertEqual(r.returncode, 1, name)
        self.assertEqual(self.restored_calls(), [])

    def test_08_non_empty_target_refused(self):
        self.flag("restored.bin", "already-has-data")
        r = self.restore()
        self.assertEqual(r.returncode, 1)
        self.assertIn("not empty", r.stderr)
        self.assertEqual(self.restored_calls(), [])

    def test_09_recovery_key_and_keyring_rules(self):
        r = self.restore(BACKUP_RESTORE_GNUPGHOME=self.pub)  # public-only keyring: cannot decrypt
        self.assertEqual(r.returncode, 1)
        self.assertIn("recovery private key", r.stderr)
        r = self.ctl("run", BACKUP_RESTORE_GNUPGHOME=self.pub)  # equal to GNUPGHOME in backup mode
        self.assertEqual(r.returncode, 1)
        self.assertIn("must differ", r.stderr)
        r = self.restore(BACKUP_RESTORE_GNUPGHOME=None)
        self.assertEqual(r.returncode, 1)

    def test_10_other_environment_backup_refused(self):
        r = self.ctl("restore", "--backup-id", self.bid, "--from", "gdrive", BACKUP_ENVIRONMENT="production",
                     BACKUP_RESTORE_CONTAINER=self.TARGET, BACKUP_RESTORE_GNUPGHOME=self.full)
        self.assertEqual(r.returncode, 1)  # production remote prefix has no such backup (isolated by path)

    def test_11_restore_failure_is_not_pass(self):
        self.flag("restore-fail")
        r = self.restore()
        self.assertEqual(r.returncode, 1)
        self.assertEqual(json.load(open(self.report))["result"], "FAIL")

    def test_12_full_pass_report_registers_retention_proof_end_to_end(self):
        self.assertEqual(self.restore(extra=("--baseline", self.baseline())).returncode, 0)
        r = self.ctl("retention", "--register-proof", self.report, BACKUP_RETENTION_ENABLED="1")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue(self.ctl("status", "--json").stdout.count('"restore_proof_registered": true') == 1)

    def test_13_image_sample_check_runs_when_requested(self):
        for k in ("carpet/aaaa1111-0000.webp",):
            os.makedirs(os.path.join(self.bin, "images"), exist_ok=True)
            open(os.path.join(self.bin, "images", k.replace("/", "_")), "w").write("IMG")
        self.flag("image-keys.json", json.dumps(["carpet/aaaa1111-0000.webp"]))
        self.assertEqual(self.ctl("images", BACKUP_IMAGES_ENABLED="1", IMAGE_SOURCE_BASE_URL="https://media.example.invalid", IMAGE_DB_NAME="carpet").returncode, 0)
        r = self.restore(extra=("--verify-images", "1"), BACKUP_IMAGES_ENABLED="1", IMAGE_SOURCE_BASE_URL="https://media.example.invalid", IMAGE_DB_NAME="carpet")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.load(open(self.report))["images_checked"], 1)

    def test_14_stats_on_authenticated_live_source_uses_credential_via_stdin_only(self):
        out = os.path.join(self.S, "base.json")
        r = self.ctl("stats", "--container", "staging-mongo", "--output", out)
        self.assertEqual(r.returncode, 0, r.stderr)
        js = open(os.path.join(self.bin, "mongosh-stdin.js")).read()
        self.assertIn("mongodb://test_backup:", js)
        self.assertNotIn("pw", "".join(open(os.path.join(self.bin, "docker-args.log")).read().splitlines()))  # argv carries no credential
        r = self.ctl("stats", "--container", "restore-test1", "--output", out, BACKUP_RESTORE_CONTAINER="restore-test1", BACKUP_RESTORE_GNUPGHOME=self.full)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("127.0.0.1:27017", open(os.path.join(self.bin, "mongosh-stdin.js")).read())


if __name__ == "__main__":
    unittest.main()
