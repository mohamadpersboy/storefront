import glob
import os
import re
import shutil
import subprocess
import unittest

from fixtures import BACKUP_DIR, ROOT

CODE = [os.path.join(BACKUP_DIR, "backupctl.sh"), os.path.join(BACKUP_DIR, "broker", "docker-broker.py"), os.path.join(BACKUP_DIR, "shim", "docker")] + glob.glob(os.path.join(BACKUP_DIR, "bk", "*.py")) + [os.path.join(BACKUP_DIR, "bkmain.py")]
UNITS = sorted(glob.glob(os.path.join(ROOT, "deploy", "systemd", "storefront-backupctl-*")))


def text(p):
    return open(p, encoding="utf-8").read()


class StaticTests(unittest.TestCase):
    def test_01_no_dangerous_commands_in_code(self):
        blob = "\n".join(text(p) for p in CODE)
        code_only = "\n".join(l for l in blob.splitlines() if not l.lstrip().startswith(("#", '"""')))
        self.assertNotRegex(code_only, r'"sync"|\'sync\'|rclone sync|"purge"|"delete",|"rmdirs"|"cleanup"')
        self.assertNotIn("--drop", re.sub(r'#.*|""".*?"""', "", blob, flags=re.S).replace("NEVER --drop", "").replace("no --drop", ""))
        self.assertNotIn("shell=True", blob)
        self.assertNotRegex(blob, r"\beval\b")
        self.assertNotIn("os.system", blob)

    def test_02_no_fingerprint_or_credential_literals(self):
        for p in CODE + glob.glob(os.path.join(BACKUP_DIR, "examples", "*")):
            t = text(p)
            self.assertIsNone(re.search(r"\b[0-9A-Fa-f]{40}\b", t), p)
            self.assertIsNone(re.search(r"(?i)github_pat_|AKIA[0-9A-Z]{12}|-----BEGIN", t), p)

    def test_03_examples_contain_only_placeholders(self):
        for p in glob.glob(os.path.join(BACKUP_DIR, "examples", "*")):
            t = text(p)
            self.assertNotRegex(t.replace("BACKUP_SECRETS_FILE=", ""), r"(?im)^[A-Z_]*(PASSWORD|SECRET|TOKEN|ACCESS_KEY)[A-Z_]*=", p)

    def test_04_shell_syntax_and_shellcheck(self):
        files = [os.path.join(BACKUP_DIR, f) for f in ("backupctl.sh", "backup-mongo.sh", "verify-local-backup.sh", "test-backup-mongo.sh")] + [os.path.join(BACKUP_DIR, "test", "run-tests.sh")]
        for f in files:
            self.assertEqual(subprocess.run(["bash", "-n", f]).returncode, 0, f)
        if shutil.which("shellcheck"):
            r = subprocess.run(["shellcheck", "-S", "warning"] + files, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stdout)
        for f in glob.glob(os.path.join(BACKUP_DIR, "bk", "*.py")) + [os.path.join(BACKUP_DIR, "bkmain.py"), os.path.join(BACKUP_DIR, "broker", "docker-broker.py"), os.path.join(BACKUP_DIR, "shim", "docker"), os.path.join(BACKUP_DIR, "validation", "validate.py")]:
            compile(text(f), f, "exec")

    def test_05_units_are_separate_and_safe(self):
        names = {os.path.basename(u) for u in UNITS}
        self.assertEqual(len(names), 8)
        for u in UNITS:
            t = text(u)
            if u.endswith(".service"):
                env = "production" if "production" in u else "staging"
                svc_user = "storefront-backup-" + env
                other_user = "storefront-backup-" + ("staging" if env == "production" else "production")
                own_dir = "/opt/storefront/backups" if env == "production" else "/opt/storefront-staging/backups"
                other_dir = "/opt/storefront-staging/backups" if env == "production" else "/opt/storefront/backups"
                self.assertRegex(t, r"ExecStart=/opt/storefront/backup-tools/backupctl\.sh (run|watch)\n")
                self.assertIn("User=" + svc_user, t)
                self.assertIn("Group=" + svc_user, t)
                self.assertNotIn(other_user, t)
                self.assertIn("Environment=BACKUP_CONFIG_DIR=/etc/storefront/%s" % env, t)
                self.assertIn("ReadWritePaths=-" + own_dir, t)
                self.assertNotIn(other_dir, t)
                self.assertNotRegex(t, r"ExecStart=.*(restore|retention|--apply)")
                self.assertIn("NoNewPrivileges=yes", t)
                self.assertIn("LoadCredential=backup-secrets:/etc/storefront/credentials/backup-mongo-%s.env" % env, t)
                self.assertNotIn("Restart=", t)
                self.assertIn("Environment=BACKUP_ENVIRONMENT=%s" % env, t)
                self.assertIn("/etc/storefront/%s/backup-%s.env" % (env, env), t)
                self.assertNotIn("/etc/storefront/%s/backup-%s.env" % (env, "staging" if env == "production" else "production"), t)
            else:
                self.assertIn("UTC", t)
                self.assertRegex(t, r"Unit=storefront-backupctl-[a-z-]+\.service")
                self.assertIn("WantedBy=timers.target", t)
        for old in ("storefront-monitor.timer", "storefront-cert-renew.timer", "storefront-notifications-0630.timer", "storefront-topup-reconcile.timer"):
            self.assertTrue(os.path.exists(os.path.join(ROOT, "deploy", "systemd", old)))


    def test_09_broker_units_and_no_docker_group_anywhere(self):
        d = os.path.join(ROOT, "deploy", "systemd")
        for env, cont, other in (("production", "storefront-mongo", "staging-mongo"), ("staging", "staging-mongo", "storefront-mongo")):
            svc_user = "storefront-backup-" + env
            sock = text(os.path.join(d, "storefront-backup-broker-%s.socket" % env))
            for need in ("Accept=no", "SocketMode=0600", "SocketUser=" + svc_user, "SocketGroup=" + svc_user,
                         "ListenStream=/run/storefront-backup-broker-%s.sock" % env, "Backlog=64"):
                self.assertIn(need, sock)
            self.assertNotIn("MaxConnections=", sock)
            svc = text(os.path.join(d, "storefront-backup-broker-%s.service" % env))
            for need in ("BROKER_CONTAINER=%s" % cont, "BROKER_CLIENT_USER=" + svc_user, "BROKER_MONGO_HOSTS=%s:27017" % cont,
                         "BROKER_MONGO_RS=rs0", "BROKER_HEADER_TIMEOUT_SECONDS=5", "BROKER_REQUEST_DEADLINE_SECONDS=30",
                         "BROKER_MAX_CONNECTIONS=4", "BROKER_RATE_PER_SECOND=32", "BROKER_RATE_BURST=64",
                         "MemoryMax=256M", "TasksMax=32", "NoNewPrivileges=yes", "CapabilityBoundingSet=\n",
                         "RestrictAddressFamilies=AF_UNIX", "ProtectSystem=strict", "SystemCallFilter=@system-service",
                         "Restart=on-failure", "BindsTo=docker.service storefront-backup-broker-%s.socket" % env):
                self.assertIn(need, svc)
            self.assertNotIn("StandardInput=socket", svc)
            self.assertNotIn(other, svc)
            for u in ("storefront-backupctl-%s.service" % env, "storefront-backupctl-watch-%s.service" % env):
                t = text(os.path.join(d, u))
                own_dir = "/opt/storefront/backups" if env == "production" else "/opt/storefront-staging/backups"
                other_dir = "/opt/storefront-staging/backups" if env == "production" else "/opt/storefront/backups"
                self.assertIn("BACKUP_DOCKER_MODE=broker", t)
                self.assertIn("Requires=storefront-backup-broker-%s.socket" % env, t)
                self.assertIn("User=" + svc_user, t)
                self.assertIn("BACKUP_CONFIG_DIR=/etc/storefront/" + env, t)
                self.assertIn("ReadWritePaths=-" + own_dir, t)
                self.assertNotIn(other_dir, t)
        for f in glob.glob(os.path.join(d, "storefront-backup*")):
            t = text(f)
            self.assertNotRegex(t, r"(?m)^(SupplementaryGroups|Group)=.*docker")
            self.assertNotRegex(t, r"(?m)^ExecStart=.*\bsudo\b")
        self.assertNotIn("docker", " ".join(text(os.path.join(d, u)) for u in os.listdir(d) if u.startswith("storefront-backupctl-") and u.endswith(".service")).replace("docker.service", "").replace("BACKUP_DOCKER_MODE", "").replace("docker-broker", ""))


    def test_06_systemd_analyze_calendar_expressions(self):
        if not shutil.which("systemd-analyze"):
            self.skipTest("systemd-analyze not installed")
        for u in UNITS:
            if u.endswith(".timer"):
                spec = re.search(r"OnCalendar=(.*)", text(u)).group(1)
                r = subprocess.run(["systemd-analyze", "calendar", spec], capture_output=True, text=True)
                self.assertEqual(r.returncode, 0, spec + r.stderr)

    def test_07_docs_mention_every_command(self):
        doc = text(os.path.join(ROOT, "docs", "PHASE10-BACKUP-AUTOMATION-CONFIG.md"))
        for cmd in ("preflight", "backup", "upload", "retry", "verify", "images", "config", "retention", "restore", "status"):
            self.assertIn("`%s" % cmd, doc)
        r = subprocess.run(["bash", os.path.join(BACKUP_DIR, "backupctl.sh"), "--help"], capture_output=True, text=True)
        for cmd in ("preflight", "backup", "upload", "retry", "verify", "images", "config", "retention", "restore", "status", "run", "watch"):
            self.assertIn(cmd, r.stdout)

    def test_08_old_script_unchanged_by_this_work(self):
        base = "351d657"  # last commit before Phase 10.2: the 10.1.5 core must still be byte-identical
        if not os.path.isdir(os.path.join(ROOT, ".git")) or subprocess.run(["git", "-C", ROOT, "cat-file", "-e", base + "^{commit}"], capture_output=True).returncode != 0:
            self.skipTest("SKIP-REASON: base commit %s is not available (not a full git checkout); CI uses fetch-depth 0 so it runs there" % base)
        r = subprocess.run(["git", "-C", ROOT, "diff", "--quiet", base, "--", "scripts/backup/backup-mongo.sh", "scripts/backup/verify-local-backup.sh", "scripts/backup/test-backup-mongo.sh", "scripts/backup/lib/process-safety.sh", "scripts/backup/lib/scan-workdir.py"])
        self.assertEqual(r.returncode, 0, "10.1.5 core files must not be modified by Phase 10.2/10.3")


if __name__ == "__main__":
    unittest.main()
