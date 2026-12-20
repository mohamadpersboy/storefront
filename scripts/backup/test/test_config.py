import os
import subprocess
import unittest

from fixtures import Base, BACKUP_DIR, ROOT
from bk import config
from bk.util import BackupError


class ConfigTests(Base):
    def resolve(self, **over):
        env = self.env(**over)
        return config.resolve(env, ())

    def test_01_valid_config_applies_defaults(self):
        cfg = self.resolve()
        self.assertEqual(cfg["BACKUP_RETENTION_ENABLED"], "0")
        self.assertEqual(cfg["BACKUP_IMAGES_ENABLED"], "0")
        self.assertEqual(cfg["BACKUP_CONFIG_ENABLED"], "0")
        self.assertEqual(cfg["BACKUP_RETRY_MAX_ATTEMPTS"], "5")

    def test_02_invalid_values_fail_closed(self):
        bad = [({"BACKUP_GPG_FINGERPRINT": "ABCD"}, "40-hex"), ({"BACKUP_GPG_FINGERPRINT": "x" * 40}, "40-hex"),
               ({"MONGO_CONTAINER": "bad name!"}, "invalid name"), ({"BACKUP_ENVIRONMENT": "dev"}, "one of"),
               ({"PARSPACK_MAX_REQUESTS_PER_MINUTE": "301"}, "between"), ({"BACKUP_UPLOAD_CONCURRENCY": "0"}, "between"),
               ({"BACKUP_RETENTION_ENABLED": "yes"}, "0 or 1"), ({"BACKUP_BASE_DIR": "relative/x"}, "absolute"),
               ({"BACKUP_WARN_FREE_KB": "1", "MIN_FREE_KB": "5"}, "smaller"), ({"GDRIVE_REMOTE": "parspack"}, "different remotes"),
               ({"BACKUP_RETRY_MAX_SECONDS": "10", "BACKUP_RETRY_BASE_SECONDS": "20"}, "smaller"),
               ({"BACKUP_BASE_DIR": "/etc"}, "system directory"), ({"BACKUP_IMAGES_ENABLED": "1"}, "IMAGE_SOURCE_BASE_URL"),
               ({"BACKUP_IMAGES_ENABLED": "1", "IMAGE_SOURCE_BASE_URL": "http://x.example", "IMAGE_DB_NAME": "d"}, "https"),
               ({"GPG_RECIPIENT": "x"}, "removed"), ({"PARSPACK_PREFIX": "../x"}, "safe segments"),
               ]
        for over, frag in bad:
            with self.assertRaises(BackupError, msg=str(over)) as cm:
                self.resolve(**over)
            self.assertIn(frag, str(cm.exception), str(over))

    def test_02b_secrets_are_required_only_by_commands_that_use_them(self):
        r = self.ctl("preflight", "--offline", BACKUP_SECRETS_FILE=None)
        self.assertEqual(r.returncode, 1)
        self.assertIn("BACKUP_SECRETS_FILE is required", r.stderr)
        r = self.ctl("status", "--json", BACKUP_SECRETS_FILE=None)  # no database credential needed to read state
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_03_required_missing(self):
        for name in ("MONGO_CONTAINER", "BACKUP_GPG_FINGERPRINT", "GNUPGHOME", "RCLONE_CONFIG", "PARSPACK_REMOTE", "PARSPACK_BUCKET",
                     "GDRIVE_REMOTE", "GDRIVE_ROOT_FOLDER_ID", "BACKUP_ENVIRONMENT"):
            with self.assertRaises(BackupError, msg=name):
                self.resolve(**{name: None})

    def test_04_cross_environment_guard(self):
        with self.assertRaises(BackupError):
            self.resolve(BACKUP_ENVIRONMENT="production", MONGO_CONTAINER="staging-mongo")
        with self.assertRaises(BackupError):
            self.resolve(BACKUP_ENVIRONMENT="staging", MONGO_CONTAINER="storefront-mongo")

    def test_05_env_files_trusted_and_secret_free(self):
        f = os.path.join(self.cfgdir, "backup.env")
        open(f, "w").write("BACKUP_LOG_LEVEL=debug\n"); os.chmod(f, 0o644)
        cfg = config.resolve(self.env(BACKUP_LOG_LEVEL=None), config.env_files(self.env()))
        self.assertEqual(cfg["BACKUP_LOG_LEVEL"], "debug")
        os.chmod(f, 0o666)
        with self.assertRaises(BackupError):
            config.parse_env_file(f)
        os.chmod(f, 0o644)
        for line, frag in (("MONGO_BACKUP_PASSWORD=x\n", "secret-like"), ("RCLONE_ACCESS_KEY=x\n", "secret-like"), ("NOT_A_SETTING=1\n", "unknown setting"),
                           ("BACKUP_LOG_LEVEL=$HOME\n", "expansion"), ("BACKUP_LOG_LEVEL=info\nBACKUP_LOG_LEVEL=debug\n", "twice"), ("garbage\n", "KEY=VALUE")):
            open(f, "w").write(line)
            with self.assertRaises(BackupError, msg=line) as cm:
                config.resolve(self.env(BACKUP_LOG_LEVEL=None), [f])
            self.assertIn(frag, str(cm.exception))

    def test_06_ambiguous_precedence_is_an_error(self):
        f = os.path.join(self.cfgdir, "backup.env")
        open(f, "w").write("BACKUP_LOG_LEVEL=debug\n"); os.chmod(f, 0o644)
        with self.assertRaises(BackupError):
            config.resolve(self.env(BACKUP_LOG_LEVEL="warn"), [f])
        self.assertEqual(config.resolve(self.env(BACKUP_LOG_LEVEL="debug"), [f])["BACKUP_LOG_LEVEL"], "debug")

    def test_07_symlinked_env_file_refused(self):
        real = os.path.join(self.cfgdir, "real.env"); open(real, "w").write("BACKUP_LOG_LEVEL=info\n"); os.chmod(real, 0o644)
        link = os.path.join(self.cfgdir, "backup.env"); os.symlink(real, link)
        with self.assertRaises(BackupError):
            config.parse_env_file(link)

    def test_08_generated_docs_and_examples_match_schema(self):
        for env, name in ((None, "backup.env.example"), ("production", "backup-production.env.example"), ("staging", "backup-staging.env.example")):
            committed = open(os.path.join(BACKUP_DIR, "examples", name), encoding="utf-8").read()
            self.assertEqual(committed, config.example_text(env), name + " is stale; regenerate with backupctl.sh schema --example")
        ref = os.path.join(ROOT, "docs", "PHASE10-BACKUP-ENV-REFERENCE.md")
        if os.path.exists(ref):
            self.assertEqual(open(ref, encoding="utf-8").read(), config.reference_markdown())

    def test_09_every_schema_row_is_complete(self):
        for v in config.load_schema():
            self.assertTrue(v.name and v.type and v.desc, v.name)
            self.assertIn(v.required, (True, False))
            if v.default:
                config._check_type(v, v.default)  # defaults must satisfy their own validator

    def test_10_no_operational_value_hardcoded_twice(self):
        # every schema variable that backup-mongo.sh also reads has the same default in both places
        sh = open(os.path.join(BACKUP_DIR, "backup-mongo.sh")).read()
        for name, default in (("BACKUP_BASE_DIR", "/opt/storefront/backups"), ("MIN_FREE_KB", "1048576"), ("MONGO_HOSTS", "127.0.0.1:27017"), ("MONGO_RS", "rs0")):
            row = [v for v in config.load_schema() if v.name == name][0]
            self.assertEqual(row.default, default)
            self.assertIn(default, sh)

    def test_11_preflight_pass_and_failures(self):
        r = self.ctl("preflight", "--offline")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("PREFLIGHT PASS", r.stdout)
        os.chmod(self.rconf, 0o644)
        r = self.ctl("preflight", "--offline")
        self.assertEqual(r.returncode, 1)
        self.assertIn("RCLONE_CONFIG", r.stdout)
        os.chmod(self.rconf, 0o600)
        r = self.ctl("preflight", "--offline", BACKUP_GPG_FINGERPRINT="A" * 40)
        self.assertEqual(r.returncode, 1)

    def test_12_preflight_rejects_private_key_in_host_keyring(self):
        r = self.ctl("preflight", "--offline", GNUPGHOME=self.full)
        self.assertEqual(r.returncode, 1)
        self.assertIn("private key", r.stdout)

    def test_13_preflight_online_checks_destinations(self):
        os.makedirs(os.path.join(self.pars, "bucket"))
        self.assertEqual(self.ctl("preflight").returncode, 0, self.last.stdout)
        self.flag("fail-remote", "gdrive")
        r = self.ctl("preflight")
        self.assertEqual(r.returncode, 1)
        self.assertIn("google_drive", r.stdout)

    def test_14_root_is_refused_by_design(self):
        sh = open(os.path.join(BACKUP_DIR, "bkmain.py")).read()
        self.assertIn("refuse_root", sh)

    def test_15_setup_writes_templates_without_overwriting(self):
        out = os.path.join(self.S, "setup-out")
        r = self.ctl("setup", "--output-dir", out)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(sorted(os.listdir(out)), ["backup-mongo.env.template", "backup-production.env", "backup-staging.env", "backup.env", "rclone.conf.template"])
        open(os.path.join(out, "backup.env"), "w").write("KEEP\n")
        self.ctl("setup", "--output-dir", out)
        self.assertEqual(open(os.path.join(out, "backup.env")).read(), "KEEP\n")
        self.assertIn("CHANGE_ME", open(os.path.join(out, "rclone.conf.template")).read())
        r = self.ctl("preflight", "--offline", BACKUP_CONFIG_DIR=out)
        self.assertEqual(r.returncode, 1)  # CHANGE_ME placeholders must never pass validation


if __name__ == "__main__":
    unittest.main()
