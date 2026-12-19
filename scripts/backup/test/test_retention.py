import datetime
import hashlib
import json
import os
import shutil
import unittest

from fixtures import Base
from bk import retention, state
from bk.state import DB_FILES, DESTS


def ids_between(start, days, per_day=1):
    out = []
    d0 = datetime.date.fromisoformat(start)
    for i in range(days):
        d = d0 + datetime.timedelta(days=i)
        for k in range(per_day):
            out.append("%sT%02d0000Z-%08x" % (d.strftime("%Y%m%d"), 1 + k * 5, i * 10 + k))
    return out


class SelectTests(unittest.TestCase):
    def test_policy_properties(self):
        ids = ids_between("2026-10-01", 79, per_day=2)
        keep = retention.select_keep(ids, 7, 4, 3)
        self.assertLessEqual(len(keep), 14)
        self.assertIn(max(ids), keep)
        days = sorted({i[:8] for i in ids})
        for d in days[-7:]:
            self.assertTrue(any(k.startswith(d) for k in keep), d)
        for first in ("20261001", "20261101", "20261201"):  # first daily of the last 3 months
            self.assertTrue(any(k.startswith(first) for k in keep), first)
        self.assertNotIn(ids[2], keep)  # the EARLIER backup of an old, non-representative day
        self.assertIn(ids[1], keep)      # Oct 1: its latest backup is the monthly representative
        # daily representative is the LATEST of the day
        self.assertIn(max(i for i in ids if i.startswith("20261218")), keep)
        self.assertEqual(retention.select_keep([], 7, 4, 3), set())

    def test_single_backup_always_kept(self):
        one = ["20261218T010000Z-00000001"]
        self.assertEqual(retention.select_keep(one, 1, 0, 0), set(one))


class RetentionTests(Base):
    ENABLE = {"BACKUP_RETENTION_ENABLED": "1"}

    def make_backup(self, bid, status="SUCCESS"):
        p = self.paths(); p.ensure()
        ldir = os.path.join(p.backups_dir, bid[:4], bid[4:6], bid[6:8], bid)
        os.makedirs(ldir, mode=0o700)
        rec = state.new_record("staging", bid, ldir, {"db": ldir})
        base = "db/%s/%s/%s/%s" % (bid[:4], bid[4:6], bid[6:8], bid)
        for name in DB_FILES:
            data = ("%s-%s" % (bid, name)).encode()
            open(os.path.join(ldir, name), "wb").write(data)
        for dest, root in (("parspack_cloud_storage", os.path.join(self.pars, "bucket/storefront-backups/staging")), ("google_drive", os.path.join(self.gd, "storefront-backups/staging"))):
            os.makedirs(os.path.join(root, base))
            files = {}
            for name in DB_FILES:
                data = ("%s-%s" % (bid, name)).encode()
                open(os.path.join(root, base, name), "wb").write(data)
                files[name] = {"size": len(data), "sha256": hashlib.sha256(data).hexdigest(), "verified_at_utc": "2026-01-01T00:00:00Z", "method": "x"}
            rec["components"]["db"]["destinations"][dest] = {"status": "VERIFIED", "files": files}
        if status != "SUCCESS":
            rec["components"]["db"]["destinations"]["google_drive"]["status"] = "PENDING"
        state.save_record(p, rec)
        state.refresh_status(p, rec)
        return ldir, base

    def fixture(self, n_days=12, per_day=1):
        ids = ids_between("2026-12-01", n_days, per_day)
        self.dirs = {i: self.make_backup(i) for i in ids}
        return ids

    def register(self, bid):
        rep = os.path.join(self.S, "report.json")
        json.dump({"result": "PASS", "baseline_compared": True, "environment": "staging", "backup_id": bid}, open(rep, "w"))
        return self.ctl("retention", "--register-proof", rep, **self.ENABLE)

    def remote_files(self, root):
        n = 0
        for _, _, fs in os.walk(root):
            n += len(fs)
        return n

    def test_01_dry_run_is_default_and_deletes_nothing(self):
        ids = self.fixture(20)
        before = self.remote_files(self.pars)
        r = self.ctl("retention")
        self.assertEqual(r.returncode, 0, r.stderr)
        out = json.loads(r.stdout)
        self.assertEqual(out["mode"], "DRY-RUN")
        self.assertTrue(out["delete_candidates"])
        self.assertEqual(self.remote_files(self.pars), before)
        self.assertTrue(all(os.path.isdir(d) for d, _ in self.dirs.values()))
        self.assertFalse(os.path.exists(self.paths().audit_dir) and os.listdir(self.paths().audit_dir))

    def test_02_apply_refused_while_disabled_by_default(self):
        self.fixture(12)
        r = self.ctl("retention", "--apply")
        self.assertEqual(r.returncode, 1)
        self.assertIn("BACKUP_RETENTION_ENABLED", r.stderr)

    def test_03_apply_refused_without_restore_proof(self):
        self.fixture(12)
        r = self.ctl("retention", "--apply", **self.ENABLE)
        self.assertEqual(r.returncode, 1)
        self.assertIn("restore proof", r.stderr)

    def test_04_proof_registration_rejects_weak_or_foreign_reports(self):
        ids = self.fixture(3)
        rep = os.path.join(self.S, "r.json")
        for doc in ({"result": "PASS_STRUCTURAL", "baseline_compared": False, "environment": "staging", "backup_id": ids[0]},
                    {"result": "PASS", "baseline_compared": True, "environment": "production", "backup_id": ids[0]},
                    {"result": "PASS", "baseline_compared": True, "environment": "staging", "backup_id": "20200101T000000Z-deadbeef"}):
            json.dump(doc, open(rep, "w"))
            r = self.ctl("retention", "--register-proof", rep, **self.ENABLE)
            self.assertEqual(r.returncode, 1, doc)
        self.assertEqual(self.register(ids[0]).returncode, 0)

    def test_05_apply_deletes_only_outside_keep_set_and_audits(self):
        ids = self.fixture(20)
        self.assertEqual(self.register(ids[-1]).returncode, 0)
        plan = json.loads(self.ctl("retention", **self.ENABLE).stdout)
        keep = set(plan["keep"])
        r = self.ctl("retention", "--apply", **self.ENABLE)
        self.assertEqual(r.returncode, 0, r.stderr)
        for bid, (ldir, base) in self.dirs.items():
            exists_local = os.path.isdir(ldir)
            exists_p = os.path.isdir(os.path.join(self.pars, "bucket/storefront-backups/staging", base)) and bool(os.listdir(os.path.join(self.pars, "bucket/storefront-backups/staging", base)))
            exists_g = os.path.isdir(os.path.join(self.gd, "storefront-backups/staging", base)) and bool(os.listdir(os.path.join(self.gd, "storefront-backups/staging", base)))
            self.assertEqual((exists_local, exists_p, exists_g), ((bid in keep,) * 3), bid)
        self.assertIn(max(ids), keep)
        audit = os.listdir(self.paths().audit_dir)
        self.assertEqual(len(audit), 1)
        lines = [json.loads(l) for l in open(os.path.join(self.paths().audit_dir, audit[0]))]
        self.assertTrue(all("ts" in l and l["event"] in ("delete-intent", "delete-done") for l in lines))
        self.assertEqual(sum(1 for l in lines if l["event"] == "delete-intent"), sum(1 for l in lines if l["event"] == "delete-done"))
        # second apply is a no-op
        n = len(lines)
        self.ctl("retention", "--apply", **self.ENABLE)
        self.assertEqual(sum(len(open(os.path.join(self.paths().audit_dir, a)).readlines()) for a in os.listdir(self.paths().audit_dir)), n)

    def test_06_latest_healthy_backup_is_never_deleted_even_with_tiny_policy(self):
        ids = self.fixture(5)
        self.assertEqual(self.register(ids[-1]).returncode, 0)
        r = self.ctl("retention", "--apply", BACKUP_RETENTION_DAILY="1", BACKUP_RETENTION_WEEKLY="0", BACKUP_RETENTION_MONTHLY="0", **self.ENABLE)
        self.assertEqual(r.returncode, 0, r.stderr)
        ldir, base = self.dirs[max(ids)]
        self.assertTrue(os.path.isdir(ldir))
        self.assertEqual(len(os.listdir(os.path.join(self.pars, "bucket/storefront-backups/staging", base))), 5)

    def test_07_non_success_backups_are_never_eligible(self):
        ids = self.fixture(12)
        partial = "20261101T010000Z-aaaaaaaa"
        ldir, base = self.make_backup(partial, status="PARTIAL")
        self.assertEqual(state.load_record(self.paths(), partial)["status"], "PARTIAL")
        self.assertEqual(self.register(ids[-1]).returncode, 0)
        self.ctl("retention", "--apply", BACKUP_RETENTION_DAILY="1", BACKUP_RETENTION_WEEKLY="0", BACKUP_RETENTION_MONTHLY="0", **self.ENABLE)
        self.assertTrue(os.path.isdir(ldir))
        self.assertTrue(os.listdir(os.path.join(self.pars, "bucket/storefront-backups/staging", base)))

    def test_08_destination_failure_stops_deletion_only_there(self):
        ids = self.fixture(20)
        self.assertEqual(self.register(ids[-1]).returncode, 0)
        gd_before = self.remote_files(self.gd)
        self.flag("fail-remote", "gdrive")
        r = self.ctl("retention", "--apply", **self.ENABLE)
        self.assertEqual(r.returncode, 0, r.stderr)
        out = json.loads(r.stdout)
        self.assertIn("google_drive", out["skipped_destinations"])
        self.assertEqual(self.remote_files(self.gd), gd_before)  # nothing deleted at the failed destination
        self.assertTrue(any(x[1] == "parspack_cloud_storage" for x in out["deleted"]))
        self.assertTrue(any(a.startswith("backup-retention|") for a in self.alerts()))

    def test_09_unprovable_retained_copy_blocks_the_destination(self):
        ids = self.fixture(20)
        self.assertEqual(self.register(ids[-1]).returncode, 0)
        ldir, base = self.dirs[max(ids)]
        f = os.path.join(self.pars, "bucket/storefront-backups/staging", base, "mongo.archive.gz.gpg")
        open(f, "ab").write(b"corrupt")
        before = self.remote_files(self.pars)
        out = json.loads(self.ctl("retention", "--apply", **self.ENABLE).stdout)
        self.assertIn("parspack_cloud_storage", out["skipped_destinations"])
        self.assertEqual(self.remote_files(self.pars), before)

    def test_10_stop_file_halts_retention(self):
        ids = self.fixture(20)
        self.assertEqual(self.register(ids[-1]).returncode, 0)
        open(os.path.join(self.base, "state", "staging-retention.stop"), "w").close()
        before = self.remote_files(self.pars)
        r = self.ctl("retention", "--apply", **self.ENABLE)
        self.assertEqual(r.returncode, 1)
        self.assertIn("stop file", r.stderr)
        self.assertEqual(self.remote_files(self.pars), before)

    def test_11_run_command_never_deletes_without_proof(self):
        ids = self.fixture(20)
        before = self.remote_files(self.pars)
        self.ctl("run", **self.ENABLE)  # retention enabled, but no proof registered
        self.assertGreaterEqual(self.remote_files(self.pars), before)  # only the new backup was added
        for bid in ids:
            self.assertTrue(os.path.isdir(self.dirs[bid][0]))


if __name__ == "__main__":
    unittest.main()
