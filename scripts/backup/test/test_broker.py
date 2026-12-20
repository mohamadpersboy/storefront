import json
import os
import pwd
import socket
import struct
import subprocess
import sys
import threading
import unittest

from fixtures import Base, BACKUP_DIR, PW

BROKER = os.path.join(BACKUP_DIR, "broker", "docker-broker.py")
SHIM = os.path.join(BACKUP_DIR, "shim", "docker")


class BrokerBase(Base):
    CONTAINER = "staging-mongo"

    def setUp(self):
        super().setUp()
        self.sock_path = os.path.join(self.S, "broker.sock")
        self.srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.srv.bind(self.sock_path); os.chmod(self.sock_path, 0o600); self.srv.listen(8)
        self.user = pwd.getpwuid(os.getuid()).pw_name
        self.client_user = self.user
        self.broker_env = {}
        self.running = True
        self.procs = []
        threading.Thread(target=self.serve, daemon=True).start()

    def tearDown(self):
        self.running = False
        self.srv.close()
        super().tearDown()

    def serve(self):  # isolated unit-test adapter for the connected-socket handler; production uses a persistent Accept=no listener
        while self.running:
            try:
                conn, _ = self.srv.accept()
            except OSError:
                return
            if sum(1 for q in self.procs if q.poll() is None) >= getattr(self, "max_conn", 4):
                conn.close()  # systemd refuses connections beyond MaxConnections
                continue
            env = {"PATH": os.environ["PATH"], "BROKER_CONTAINER": self.CONTAINER, "BROKER_CLIENT_USER": self.client_user,
                   "BROKER_DOCKER": os.path.join(self.bin, "docker"),
                   "BROKER_MONGO_HOSTS": HOSTS, "BROKER_MONGO_RS": "rs0", **self.broker_env}
            p = subprocess.Popen([sys.executable, BROKER], stdin=conn.fileno(), env=env, stderr=subprocess.PIPE)
            conn.close()
            self.procs.append(p)

    def shim(self, *argv, stdin=b"", sock=None, **kw):
        env = {"PATH": os.environ["PATH"], "STOREFRONT_BACKUP_BROKER_SOCKET": sock or self.sock_path}
        return subprocess.run([sys.executable, SHIM] + list(argv), input=stdin, env=env, capture_output=True, timeout=60)

    def docker_log(self):
        p = os.path.join(self.bin, "docker-args.log")
        return open(p).read().splitlines() if os.path.exists(p) else []


HOSTS = "127.0.0.1:27017"
URI = "mongodb://test_backup:pw%21x@127.0.0.1:27017/admin?replicaSet=rs0&authSource=admin&serverSelectionTimeoutMS=8000"
URI_ROOT = URI.replace("/admin?", "/?")
INVENTORY = ("const c = new Mongo(%s);\nconst r = c.getDB('admin').runCommand({listDatabases:1,nameOnly:true});\n"
             "if (r.ok !== 1) { throw new Error('listDatabases failed'); }\n"
             "print(JSON.stringify(r.databases.map(x => x.name).filter(x => x !== 'local').sort())); c.close();\n") % json.dumps(URI)
YAML = "uri: %s\n" % json.dumps(URI_ROOT)


class BrokerTests(BrokerBase):
    def test_01_allowlisted_commands_work_and_are_tagged_as_broker(self):
        r = self.shim("exec", self.CONTAINER, "mongodump", "--version")
        self.assertEqual((r.returncode, r.stdout.strip()), (0, b"mongodump version 100.11.0"))
        r = self.shim("exec", "-i", self.CONTAINER, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin", stdin=INVENTORY.replace("listDatabases:1,nameOnly", "listDatabases:1,nameOnly").encode())
        self.assertEqual(r.returncode, 0)
        self.assertIn(b'"carpet"', r.stdout)
        import docker_broker_mod as m
        r = self.shim("exec", "-i", self.CONTAINER, "sh", "-c", m.DUMP_SH, stdin=YAML.encode())
        self.assertEqual((r.returncode, r.stdout), (0, b"SYNTHETIC-MONGO-ARCHIVE-0\n"))
        self.assertTrue(all(l.startswith("broker|") for l in self.docker_log()), self.docker_log())

    def test_02_inspect_returns_exit_code_only_never_container_env(self):
        self.flag("inspect-%s.json" % self.CONTAINER, '[{"Config":{"Env":["MONGO_INITDB_ROOT_PASSWORD=topsecret"]}}]')
        r = self.shim("inspect", self.CONTAINER)
        self.assertEqual((r.returncode, r.stdout), (0, b""))
        self.assertNotIn(b"topsecret", r.stdout + r.stderr)

    def test_03_everything_else_is_denied_and_docker_is_never_called(self):
        import docker_broker_mod as m
        C = self.CONTAINER
        bad = [["run", "-v", "/:/host", "alpine"], ["exec", "-u", "root", "-i", C, "sh"], ["exec", "-i", C, "sh", "-c", "id"],
               ["exec", "-i", C, "sh", "-c", m.DUMP_SH + "; id"], ["exec", "-i", C, "bash", "-c", m.DUMP_SH],
               ["exec", "-i", "storefront-mongo", "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"],
               ["exec", "-i", C, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin", "--eval", "x"],
               ["exec", "-i", C, "mongosh", "--quiet", "--nodb", "--file", "/etc/shadow"],
               ["exec", "--privileged", "-i", C, "sh"], ["inspect", C, "--format", "{{.Config.Env}}"], ["inspect", "other"],
               ["cp", C + ":/data", "/tmp/x"], ["-H", "tcp://evil:2375", "ps"], ["exec", C, "mongodump", "--version", "--help"],
               ["exec", C, "mongodump", "--archive"], ["ps"], ["images"], ["--version"], []]
        for argv in bad:
            r = self.shim(*argv)
            self.assertEqual(r.returncode, 126, argv)
            self.assertIn(b"denied", r.stderr, argv)
        self.assertEqual(self.docker_log(), [])

    def test_04_malformed_requests_are_denied(self):
        def raw(payload):
            s = socket.socket(socket.AF_UNIX); s.connect(self.sock_path)
            data = b""
            try:
                s.sendall(payload); s.shutdown(socket.SHUT_WR)
                while True:
                    d = s.recv(4096)
                    if not d:
                        return data
                    data += d
            except (ConnectionResetError, BrokenPipeError):
                return data or b"126 (connection cut by broker)"
        for payload in (b"not json\n", b'{"argv": "inspect"}\n', b'{"argv": [1, 2]}\n', b'{}\n', b"x" * 10000, b'{"argv": ["inspect", "staging-mongo"]'):
            out = raw(payload)
            self.assertIn(b"126", out, payload[:30])
        self.assertEqual(self.docker_log(), [])

    def test_05_wrong_peer_user_is_denied(self):
        self.client_user = "root" if self.user != "root" else "nobody"
        r = self.shim("exec", self.CONTAINER, "mongodump", "--version")
        self.assertEqual(r.returncode, 126)
        self.assertIn(b"authorised backup user", r.stderr)
        self.assertEqual(self.docker_log(), [])

    def test_06_unconfigured_broker_denies_everything(self):
        self.CONTAINER = ""
        r = self.shim("exec", "x", "mongodump", "--version")
        self.assertEqual(r.returncode, 126)

    def test_07_exit_code_and_stderr_are_propagated(self):
        import docker_broker_mod as m
        self.flag("dump-fail")
        r = self.shim("exec", "-i", self.CONTAINER, "sh", "-c", m.DUMP_SH, stdin=YAML.encode())
        self.assertEqual(r.returncode, 42)
        self.assertIn(b"synthetic mongodump failure", r.stderr)

    def test_08_oversized_stdin_is_cut_off(self):
        import docker_broker_mod as m
        r = self.shim("exec", "-i", self.CONTAINER, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin", stdin=b"x" * (2 * 1024 * 1024))
        self.assertEqual(r.returncode, 126)
        self.assertEqual(self.docker_log(), [])

    def test_15_stdin_must_match_fixed_templates(self):
        import docker_broker_mod as m
        mo = ["exec", "-i", self.CONTAINER, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"]
        ok = self.shim(*mo, stdin=INVENTORY.encode())
        self.assertEqual(ok.returncode, 0, ok.stderr)
        evil = [INVENTORY + "require('child_process').execSync('id');\n", INVENTORY.replace("listDatabases", "dropDatabase"),
                INVENTORY.replace("127.0.0.1:27017", "evil.example:27017/x;y"), INVENTORY.replace(URI, "mongodb://a:b@h:1/admin?x=1"),
                "db.getSiblingDB('admin').dropAllUsers()\n", "", INVENTORY.replace("c.close();", "c.close(); load('/etc/passwd');"),
                INVENTORY.replace("test_backup", "a b")]
        before = len(self.docker_log())
        for text in evil:
            r = self.shim(*mo, stdin=text.encode())
            self.assertEqual(r.returncode, 126, text[:60])
            self.assertIn(b"fixed template", r.stderr)
        for text in ("uri: \"mongodb://u:p@h:1/?replicaSet=r&authSource=admin&serverSelectionTimeoutMS=8000\"\nsystemLog: {}\n", "uri: x\n", YAML + "extra: 1\n"):
            r = self.shim("exec", "-i", self.CONTAINER, "sh", "-c", m.DUMP_SH, stdin=text.encode())
            self.assertEqual(r.returncode, 126, text)
        self.assertEqual(len(self.docker_log()), before)

    def test_16_real_generators_produce_accepted_scripts(self):
        import docker_broker_mod as m
        from bk import images
        env = dict(os.environ, MONGO_BACKUP_USER="test_backup", MONGO_BACKUP_PASSWORD="pw!x", MONGO_HOSTS="127.0.0.1:27017", MONGO_RS="rs0")
        txt = open(os.path.join(BACKUP_DIR, "backup-mongo.sh")).read()
        body = txt.split("inventory_step() {")[1].split("<<'PY'")[1].split("\nPY\n")[0]
        # the heredoc python of backup-mongo.sh is the real producer of the inventory script
        out = subprocess.run([sys.executable, "-c", body.split("\n", 1)[1]], env=env, capture_output=True, text=True).stdout
        self.assertTrue(m.stdin_ok("mongosh", out.encode(), m.parse_hosts(HOSTS), "rs0"), out)
        js = images._mongo_js("https://media.example.invalid/", "carpet", "test_backup", "pw!x", "127.0.0.1:27017", "rs0")
        self.assertTrue(m.stdin_ok("mongosh", js.encode(), m.parse_hosts(HOSTS), "rs0"), js[:200])
        self.assertFalse(m.stdin_ok("mongosh", (js + "x").encode(), m.parse_hosts(HOSTS), "rs0"))
        yaml_gen = 'import json,urllib.parse as u;print("uri: "+json.dumps("mongodb://%s:%s@127.0.0.1:27017/?replicaSet=rs0&authSource=admin&serverSelectionTimeoutMS=8000"%(u.quote("test_backup",safe=""),u.quote("pw!x",safe=""))))'
        self.assertTrue(m.stdin_ok("dump", subprocess.run([sys.executable, "-c", yaml_gen], capture_output=True, text=True).stdout.encode(), m.parse_hosts(HOSTS), "rs0"))

    def test_17_dropped_or_reset_connection_gives_clean_error_not_a_traceback(self):
        import struct as st_
        path = os.path.join(self.S, "dropper.sock")
        srv = socket.socket(socket.AF_UNIX); srv.bind(path); srv.listen(8)
        def drop():
            for mode in ("close", "reset"):
                c, _ = srv.accept()
                if mode == "reset":
                    c.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, st_.pack("ii", 1, 0))
                c.close()
        t = threading.Thread(target=drop, daemon=True); t.start()
        for _ in range(2):
            r = self.shim("exec", self.CONTAINER, "mongodump", "--version", sock=path)
            self.assertEqual(r.returncode, 125)
            self.assertNotIn(b"Traceback", r.stderr)
            self.assertIn(b"docker shim:", r.stderr)
        srv.close()

    def test_09_client_environment_cannot_influence_docker(self):
        env = {"PATH": os.environ["PATH"], "STOREFRONT_BACKUP_BROKER_SOCKET": self.sock_path, "DOCKER_HOST": "tcp://evil:1", "DOCKER_CONFIG": "/tmp/evil"}
        r = subprocess.run([sys.executable, SHIM, "exec", self.CONTAINER, "mongodump", "--version"], env=env, capture_output=True)
        self.assertEqual(r.returncode, 0)
        src = open(BROKER).read()
        self.assertIn('env = {"PATH"', src)
        self.assertNotIn("os.environ.copy", src)

    def test_10_dump_script_matches_backup_mongo_sh_exactly(self):
        import docker_broker_mod as m
        out = subprocess.run(["bash", "-c", "src=$(sed -n '/^REMOTE_DUMP_SH=/p' \"$1\"); eval \"$src\"; printf %s \"$REMOTE_DUMP_SH\"", "_", os.path.join(BACKUP_DIR, "backup-mongo.sh")], capture_output=True, text=True).stdout
        self.assertEqual(out, m.DUMP_SH)

    def test_11_shim_without_socket_fails_closed(self):
        r = subprocess.run([sys.executable, SHIM, "inspect", "x"], env={"PATH": os.environ["PATH"]}, capture_output=True)
        self.assertEqual(r.returncode, 125)
        r = subprocess.run([sys.executable, SHIM, "inspect", "x"], env={"PATH": os.environ["PATH"], "STOREFRONT_BACKUP_BROKER_SOCKET": "/nonexistent.sock"}, capture_output=True)
        self.assertEqual(r.returncode, 125)

    def test_12_full_backup_run_works_through_the_broker_without_direct_docker(self):
        # PATH for backupctl contains the fake docker too; every recorded call must nevertheless come from the broker.
        r = self.ctl("run", BACKUP_DOCKER_MODE="broker", BACKUP_BROKER_SOCKET=self.sock_path, MONGO_CONTAINER=self.CONTAINER)
        self.assertEqual(r.returncode, 0, r.stderr + r.stdout)
        log = self.docker_log()
        self.assertTrue(log)
        self.assertTrue(all(l.startswith("broker|") for l in log), log)
        self.assertNotIn(PW.encode(), (r.stdout + r.stderr).encode())
        pre = self.ctl("preflight", "--offline", BACKUP_DOCKER_MODE="broker", BACKUP_BROKER_SOCKET=self.sock_path)
        self.assertEqual(pre.returncode, 0, pre.stdout)

    def test_13_backup_with_broker_down_fails_closed_no_fallback_to_direct(self):
        self.srv.close(); os.unlink(self.sock_path)
        r = self.ctl("run", BACKUP_DOCKER_MODE="broker", BACKUP_BROKER_SOCKET=self.sock_path)
        self.assertEqual(r.returncode, 1)
        self.assertEqual(self.docker_log(), [])  # the fake docker on PATH was never used directly

    def test_14_broker_never_shells_out_or_trusts_client_values(self):
        src = open(BROKER).read()
        for bad in ("shell=True", "os.system", "eval(", "exec(", "sudo"):
            self.assertNotIn(bad, src)


if __name__ == "__main__":
    unittest.main()
