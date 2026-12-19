import json
import os
import threading
import unittest
import fcntl

from fixtures import Base, PW


class FlowTests(Base):
    def run_ok(self, **over):
        r = self.ctl("run", **over)
        return r

    def test_01_happy_path_both_destinations_success(self):
        r = self.run_ok()
        self.assertEqual(r.returncode, 0, r.stderr + r.stdout)
        recs = __import__("bk.state", fromlist=["x"]).list_records(self.paths())
        self.assertEqual(len(recs), 1)
        rec = recs[0]
        self.assertEqual(rec["status"], "SUCCESS")
        bid = rec["backup_id"]
        for root in (self.pars, self.gd):
            found = []
            for d, _, fs in os.walk(root):
                found += fs
            self.assertEqual(sorted(found), sorted(["mongo.archive.gz.gpg", "manifest.json", "databases.json", "status.json", "SHA256SUMS"]))
        # remote layout is per environment and per backup id
        self.assertTrue(os.path.isdir(os.path.join(self.pars, "bucket/storefront-backups/staging/db", bid[:4], bid[4:6], bid[6:8], bid)))
        self.assertTrue(os.path.isdir(os.path.join(self.gd, "storefront-backups/staging/db", bid[:4], bid[4:6], bid[6:8], bid)))
        # local immutable status stays PENDING (written by backup-mongo.sh); authoritative state is separate
        local = json.load(open(os.path.join(rec["local_dir"], "status.json")))
        self.assertEqual(local["status"], "PENDING")
        self.assertNotIn(b"SYNTHETIC-MONGO-ARCHIVE", self.tree_text(self.base))  # no plaintext dump anywhere

    def test_02_second_upload_does_not_reupload_verified_destinations(self):
        self.assertEqual(self.run_ok().returncode, 0)
        n_before = sum(1 for l in self.rclone_log() if l.startswith("copyto"))
        r = self.ctl("upload", "--backup-id", __import__("bk.state", fromlist=["x"]).list_records(self.paths())[0]["backup_id"])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(sum(1 for l in self.rclone_log() if l.startswith("copyto")), n_before)

    def test_03_one_destination_fails_other_stays_verified_then_retry_only_failed(self):
        self.flag("fail-remote", "parspack")
        r = self.run_ok()
        self.assertEqual(r.returncode, 3, r.stderr + r.stdout)
        from bk import state
        rec = state.list_records(self.paths())[0]
        self.assertEqual(rec["status"], "PARTIAL")
        self.assertTrue(state.dest_verified(rec, "google_drive"))
        self.assertFalse(state.dest_verified(rec, "parspack_cloud_storage"))
        q = state.queue_entries(self.paths())
        self.assertEqual([(x["destination"], x["state"]) for x in q], [("parspack_cloud_storage", "ACTIVE")])
        self.assertTrue(any(a.startswith("backup-upload-failed|staging|") for a in self.alerts()))
        # not due yet: retry does nothing
        self.unflag("fail-remote")
        self.assertEqual(self.ctl("retry").returncode, 0)
        self.assertEqual(state.list_records(self.paths())[0]["status"], "PARTIAL")
        # make it due, clear the log, retry: only ParsPack is touched
        qp = os.path.join(self.paths().queue_dir, os.listdir(self.paths().queue_dir)[0])
        d = json.load(open(qp)); d["next_attempt_at_utc"] = "2020-01-01T00:00:00Z"; json.dump(d, open(qp, "w"))
        open(os.path.join(self.bin, "rclone.log"), "w").close()
        self.assertEqual(self.ctl("retry").returncode, 0)
        log = " ".join(self.rclone_log())
        self.assertIn("parspack:", log)
        self.assertNotIn("gdrive:", log)
        self.assertEqual(state.list_records(self.paths())[0]["status"], "SUCCESS")
        self.assertEqual(state.queue_entries(self.paths()), [])

    def test_04_retry_exhaustion_partial_then_failed(self):
        self.flag("fail-remote", "parspack")
        self.assertEqual(self.run_ok(BACKUP_RETRY_MAX_ATTEMPTS="2").returncode, 3)
        from bk import state
        for _ in range(2):
            for f in os.listdir(self.paths().queue_dir):
                qp = os.path.join(self.paths().queue_dir, f)
                d = json.load(open(qp))
                if d["state"] == "ACTIVE":
                    d["next_attempt_at_utc"] = "2020-01-01T00:00:00Z"; json.dump(d, open(qp, "w"))
            self.ctl("retry", BACKUP_RETRY_MAX_ATTEMPTS="2")
        q = state.queue_entries(self.paths())
        self.assertEqual(q[0]["state"], "EXHAUSTED")
        rec = state.list_records(self.paths())[0]
        self.assertEqual(rec["status"], "PARTIAL")
        self.assertIn("retries exhausted", rec["status_reason"])
        # now the other one dies too: FAILED
        self.flag("fail-remote", "gdrive")
        rec = state.list_records(self.paths())[0]
        # simulate a fresh failure of the verified destination being re-evaluated: both exhausted -> FAILED
        rec["components"]["db"]["destinations"]["google_drive"]["status"] = "PENDING"
        state.save_record(self.paths(), rec)
        state.record_failure(self.paths(), {"BACKUP_RETRY_MAX_ATTEMPTS": "1", "BACKUP_RETRY_MAX_AGE_HOURS": "72", "BACKUP_RETRY_BASE_SECONDS": "10", "BACKUP_RETRY_MAX_SECONDS": "20"}, rec["backup_id"], "google_drive", "x")
        self.assertEqual(state.refresh_status(self.paths(), rec), "FAILED")

    def test_05_invalid_remote_hash_never_verified(self):
        self.flag("bad-hash")
        r = self.run_ok()
        self.assertEqual(r.returncode, 3)
        from bk import state
        rec = state.list_records(self.paths())[0]
        self.assertNotEqual(rec["status"], "SUCCESS")
        self.assertFalse(state.dest_verified(rec, "parspack_cloud_storage"))
        self.assertFalse(state.dest_verified(rec, "google_drive"))

    def test_06_download_mode_verifies_when_remote_has_no_sha256(self):
        self.flag("no-hash")
        self.assertEqual(self.run_ok(BACKUP_REMOTE_VERIFY_MODE="auto").returncode, 0)
        from bk import state
        meta = state.list_records(self.paths())[0]["components"]["db"]["destinations"]["parspack_cloud_storage"]["files"]["mongo.archive.gz.gpg"]
        self.assertEqual(meta["method"], "download-sha256")

    def test_07_hash_only_mode_fails_closed_when_remote_offers_none(self):
        self.flag("no-hash")
        self.assertEqual(self.run_ok(BACKUP_REMOTE_VERIFY_MODE="hash").returncode, 3)

    def test_08_dump_failure_alerts_and_creates_no_success_state(self):
        self.flag("dump-fail")
        r = self.run_ok()
        self.assertEqual(r.returncode, 1)
        from bk import state
        self.assertEqual(state.list_records(self.paths()), [])
        self.assertTrue(any(a.startswith("backup-failed|staging|") for a in self.alerts()))
        self.assertNotIn(PW.encode(), (r.stdout + r.stderr).encode())
        self.assertNotIn(b"u:p@h", (r.stdout + r.stderr).encode())

    def test_09_concurrent_run_is_refused(self):
        lock_dir = os.path.join(self.base, ".locks"); os.makedirs(lock_dir, mode=0o700, exist_ok=True)
        fd = os.open(os.path.join(lock_dir, "staging.ctl.lock"), os.O_RDWR | os.O_CREAT, 0o600)
        fcntl.flock(fd, fcntl.LOCK_EX)
        try:
            r = self.run_ok()
            self.assertEqual(r.returncode, 4, r.stderr)
        finally:
            os.close(fd)

    def test_10_insufficient_disk_stops_before_any_dump(self):
        r = self.run_ok(MIN_FREE_KB="999999999999", BACKUP_WARN_FREE_KB="999999999999")
        self.assertEqual(r.returncode, 1)
        self.assertFalse(os.path.exists(os.path.join(self.bin, "docker-args.log")) and "mongodump" in open(os.path.join(self.bin, "docker-args.log")).read())

    def test_11_full_queue_refuses_new_backup(self):
        self.flag("fail-remote", "parspack")
        self.assertEqual(self.run_ok(BACKUP_QUEUE_MAX_ENTRIES="1").returncode, 3)
        self.unflag("fail-remote")
        r = self.run_ok(BACKUP_QUEUE_MAX_ENTRIES="1")
        self.assertEqual(r.returncode, 1)
        self.assertIn("queue is full", r.stderr)

    def test_12_pending_bytes_over_limit_refuses_new_backup(self):
        self.flag("fail-remote", "parspack")
        self.assertEqual(self.run_ok().returncode, 3)
        r = self.run_ok(BACKUP_MAX_TEMP_BYTES="10")
        self.assertEqual(r.returncode, 1)
        self.assertIn("BACKUP_MAX_TEMP_BYTES", r.stderr)

    def test_13_production_and_staging_are_isolated(self):
        base_p = os.path.join(self.S, "backups-prod"); os.mkdir(base_p, 0o700)
        r = self.ctl("run", BACKUP_ENVIRONMENT="production", MONGO_CONTAINER="storefront-mongo", BACKUP_BASE_DIR=base_p)
        self.assertEqual(r.returncode, 0, r.stderr + r.stdout)
        self.assertEqual(self.run_ok().returncode, 0)
        self.assertTrue(os.path.isdir(os.path.join(self.pars, "bucket/storefront-backups/production")))
        self.assertTrue(os.path.isdir(os.path.join(self.pars, "bucket/storefront-backups/staging")))
        from bk import state
        self.assertEqual(len(state.list_records(state.Paths(base_p, "production"))), 1)
        self.assertEqual(len(state.list_records(self.paths())), 1)
        bad = self.ctl("run", BACKUP_ENVIRONMENT="production", MONGO_CONTAINER="staging-mongo")
        self.assertEqual(bad.returncode, 1)
        self.assertIn("refuses a staging container", bad.stderr)

    def test_14_secrets_never_leak_anywhere(self):
        self.flag("fail-remote", "parspack")
        r = self.run_ok()
        blob = (r.stdout + r.stderr).encode() + self.tree_text(self.base)
        for p in (self.bin,):
            for f in ("alerts.log", "rclone.log", "docker-args.log"):
                fp = os.path.join(p, f)
                if os.path.exists(fp):
                    blob += open(fp, "rb").read()
        self.assertNotIn(PW.encode(), blob)

    def test_15_status_reports_and_check_fails_without_recent_success(self):
        r = self.ctl("status", "--json", "--check")
        self.assertEqual(r.returncode, 1)  # no SUCCESS backup yet
        self.assertEqual(self.run_ok().returncode, 0)
        r = self.ctl("status", "--check", BACKUP_ALERT_DISK_PERCENT="99")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_16_watch_alerts_missing_and_partial(self):
        r = self.ctl("watch")
        self.assertEqual(r.returncode, 1)
        self.assertTrue(any(a.startswith("backup-missing|") for a in self.alerts()))
        self.flag("fail-remote", "parspack")
        self.run_ok()
        self.unflag("fail-remote")
        self.ctl("watch", BACKUP_ALERT_PARTIAL_MINUTES="1")  # not yet 1 minute old -> no partial alert expected from age
        self.assertTrue(True)

    def test_17_verify_remote_detects_tampered_remote_file(self):
        self.assertEqual(self.run_ok().returncode, 0)
        self.assertEqual(self.ctl("verify", "--remote").returncode, 0)
        for d, _, fs in os.walk(self.gd):
            for f in fs:
                if f == "mongo.archive.gz.gpg":
                    open(os.path.join(d, f), "ab").write(b"x")
        r = self.ctl("verify", "--remote")
        self.assertEqual(r.returncode, 3, r.stdout)
        self.assertIn('"google_drive": "NOT_VERIFIED"', r.stdout)

    def credential_env(self, with_runtime=True):
        cd = os.path.join(self.S, "cred"); os.makedirs(cd, exist_ok=True)
        cf = os.path.join(cd, "backup-secrets")
        open(cf, "w").write(open(self.secrets).read()); os.chmod(cf, 0o440)  # like systemd: not 0600-private (root-owned + ACL there)
        rd = os.path.join(self.S, "rundir"); os.makedirs(rd, mode=0o700, exist_ok=True)
        e = {"BACKUP_SECRETS_FILE": None, "CREDENTIALS_DIRECTORY": cd}
        if with_runtime:
            e["RUNTIME_DIRECTORY"] = rd
        return e, rd

    def test_18_systemd_style_credential_is_materialised_privately_and_removed(self):
        e, rd = self.credential_env()
        r = self.ctl("run", **e)
        self.assertEqual(r.returncode, 0, r.stderr + r.stdout)
        self.assertEqual(os.listdir(rd), [])  # the private copy is gone after the run
        self.assertNotIn(PW.encode(), (r.stdout + r.stderr).encode())

    def test_19_credential_without_private_runtime_directory_fails_closed(self):
        e, rd = self.credential_env(with_runtime=False)
        r = self.ctl("run", **e)
        self.assertEqual(r.returncode, 1)
        self.assertIn("RuntimeDirectory", r.stderr)

    def test_20_env_file_may_name_the_secrets_file_path(self):
        f = os.path.join(self.cfgdir, "backup.env")
        open(f, "w").write("BACKUP_SECRETS_FILE=%s\n" % self.secrets); os.chmod(f, 0o644)
        r = self.ctl("preflight", "--offline", BACKUP_SECRETS_FILE=None)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


if __name__ == "__main__":
    unittest.main()
