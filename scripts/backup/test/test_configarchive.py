import io
import os
import subprocess
import tarfile
import unittest

from fixtures import Base
from bk import configarchive, state
from bk.util import BackupError

SECRET = "SUPER-SECRET-ENV-VALUE-12345"


class ConfigArchiveTests(Base):
    def fixture_root(self):
        root = os.path.join(self.S, "fakeroot")
        def put(path, text, mode=0o600):
            p = os.path.join(root, path.lstrip("/")); os.makedirs(os.path.dirname(p), exist_ok=True)
            open(p, "w").write(text); os.chmod(p, mode)
        put("/opt/storefront-staging/.env.staging", "TOKEN=%s\n" % SECRET)
        put("/opt/storefront/repo/docker-compose.staging.yml", "services: {}\n", 0o644)
        put("/opt/storefront/nginx/conf.d/default.conf", "server {}\n", 0o644)
        put("/etc/systemd/system/storefront-backupctl-staging.service", "[Unit]\n", 0o644)
        put("/etc/systemd/system/other-thing.service", "NOT-ALLOWLISTED\n", 0o644)
        put("/etc/passwd", "root:x:0:0\n", 0o644)
        return root

    def cfg(self):
        from bk import config
        return config.resolve(self.env(), ())

    def build(self, root):
        p = self.paths(); p.ensure()
        return configarchive.build(self.cfg(), p, "20261218T010000Z-aaaaaaaa", root=root)

    def decrypt_tar(self, cdir):
        env = {"PATH": os.environ["PATH"], "GNUPGHOME": self.full, "HOME": self.home}
        out = subprocess.run(["gpg", "--batch", "--decrypt", os.path.join(cdir, "config.tar.gpg")], env=env, capture_output=True).stdout
        subprocess.run(["gpgconf", "--kill", "all"], env=env, capture_output=True)
        return tarfile.open(fileobj=io.BytesIO(out))

    def test_01_only_allowlisted_files_are_archived_and_encrypted(self):
        cdir = self.build(self.fixture_root())
        names = self.decrypt_tar(cdir).getnames()
        self.assertIn("opt/storefront-staging/.env.staging", names)
        self.assertIn("etc/systemd/system/storefront-backupctl-staging.service", names)
        self.assertNotIn("etc/passwd", names)
        self.assertNotIn("etc/systemd/system/other-thing.service", names)
        self.assertIn("INDEX.json", names)

    def test_02_no_plaintext_secret_in_any_artifact(self):
        self.build(self.fixture_root())
        self.assertNotIn(SECRET.encode(), self.tree_text(self.paths().config_dir))
        self.assertNotIn(b"opt/storefront-staging/.env.staging\x00", self.tree_text(self.paths().config_dir))  # no tar header in the clear

    def test_03_manifest_has_hashes_only_for_non_secret_files(self):
        import json
        cdir = self.build(self.fixture_root())
        m = json.load(open(os.path.join(cdir, "config-manifest.json")))
        by = {f["path"]: f for f in m["files"]}
        self.assertNotIn("sha256", by["/opt/storefront-staging/.env.staging"])
        self.assertIn("sha256", by["/opt/storefront/nginx/conf.d/default.conf"])
        self.assertEqual(m["encryption"]["recipient_fingerprint"], self.fpr)

    def test_04_symlink_and_oversize_are_refused(self):
        root = self.fixture_root()
        p = os.path.join(root, "opt/storefront/edge.env"); os.symlink("/etc/passwd", p)
        with self.assertRaises(BackupError) as cm:
            self.build(root)
        self.assertIn("symlink", str(cm.exception))
        os.unlink(p)
        open(p, "w").write("x" * (1024 * 1024 + 1))
        with self.assertRaises(BackupError) as cm:
            self.build(root)
        self.assertIn("1 MiB", str(cm.exception))

    def test_05_required_file_missing_fails_closed(self):
        root = self.fixture_root()
        os.unlink(os.path.join(root, "opt/storefront-staging/.env.staging"))
        with self.assertRaises(BackupError) as cm:
            self.build(root)
        self.assertIn("required", str(cm.exception))

    def test_06_unreadable_secret_fails_closed(self):
        root = self.fixture_root()
        os.chmod(os.path.join(root, "opt/storefront-staging/.env.staging"), 0)
        with self.assertRaises(BackupError) as cm:
            self.build(root)
        self.assertIn("not readable", str(cm.exception))

    def test_07_verify_local_detects_tamper(self):
        cdir = self.build(self.fixture_root())
        configarchive.verify_local(cdir)
        with open(os.path.join(cdir, "config.tar.gpg"), "ab") as f:
            f.write(b"x")
        with self.assertRaises(BackupError):
            configarchive.verify_local(cdir)

    def test_08_no_environment_variable_can_add_a_path(self):
        import inspect
        self.assertNotIn("environ", inspect.getsource(configarchive.allowlist))
        self.assertNotIn("cfg", inspect.getsource(configarchive.allowlist))
        self.assertNotIn("BACKUP_CONFIG_PATHS", open(configarchive.__file__).read())

    def test_09_run_with_config_enabled_delivers_config_component(self):
        # exercised through the real command; FILES under / are absent, so the required-file rule must fail closed and
        # mark the backup FAILED while the database component is still delivered
        r = self.ctl("run", BACKUP_CONFIG_ENABLED="1")
        recs = state.list_records(self.paths())
        self.assertEqual(len(recs), 1)
        self.assertEqual(recs[0]["status"], "FAILED")
        self.assertTrue(state.dest_verified(recs[0], "parspack_cloud_storage"))
        self.assertTrue(any(a.startswith("backup-config|") for a in self.alerts()))


if __name__ == "__main__":
    unittest.main()
