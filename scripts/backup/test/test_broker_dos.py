import json
import os
import socket
import threading
import time
import unittest

from fixtures import BACKUP_DIR
from test_broker import BrokerBase, INVENTORY, URI

MONGOSH = ["exec", "-i", "staging-mongo", "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"]
HEADER = (json.dumps({"argv": MONGOSH}) + "\n").encode()
SECRET_MARK = b"pw%21x"


class SlowClientTests(BrokerBase):
    """Deadlines are short (header 1 s, request 2 s) via the same variables the unit sets. Every assertion waits on an
    event (EOF from the broker, process exit) with a generous upper bound, so nothing depends on racing sleeps."""

    def setUp(self):
        super().setUp()
        self.broker_env = {"BROKER_HEADER_TIMEOUT_SECONDS": "1", "BROKER_REQUEST_DEADLINE_SECONDS": "2", "BROKER_SEND_TIMEOUT_SECONDS": "1"}

    def connect(self):
        s = socket.socket(socket.AF_UNIX); s.settimeout(15); s.connect(self.sock_path); return s

    def drain(self, s):
        data = b""
        try:
            while True:
                d = s.recv(4096)
                if not d:
                    return data
                data += d
        except (ConnectionResetError, BrokenPipeError):
            return data

    def assert_denied(self, data, frag=None):
        self.assertIn(b"126", data)
        if frag:
            self.assertIn(frag, data)
        self.assertNotIn(SECRET_MARK, data)

    def assert_broker_gone_and_docker_untouched(self):
        deadline = time.monotonic() + 15
        for p in list(self.procs):
            self.assertEqual(p.wait(timeout=max(0.1, deadline - time.monotonic())), 0)
        self.assertEqual(self.docker_log(), [])

    def test_01_incomplete_header_times_out(self):
        s = self.connect(); s.sendall(b'{"argv": ["inspect"')
        t0 = time.monotonic(); data = self.drain(s)
        self.assert_denied(data, b"timed out"); self.assertLess(time.monotonic() - t0, 6)
        self.assert_broker_gone_and_docker_untouched()

    def test_02_slow_header_drip_cannot_extend_the_deadline(self):
        s = self.connect(); stop = threading.Event()
        def drip():
            for ch in HEADER[:-1]:  # never sends the newline
                if stop.is_set():
                    return
                try:
                    s.sendall(bytes([ch]))
                except OSError:
                    return
                stop.wait(0.2)
        threading.Thread(target=drip, daemon=True).start()
        t0 = time.monotonic(); data = self.drain(s); stop.set()
        self.assert_denied(data, b"timed out"); self.assertLess(time.monotonic() - t0, 6)
        self.assert_broker_gone_and_docker_untouched()

    def test_03_incomplete_stdin_times_out_without_running_docker(self):
        s = self.connect(); s.sendall(HEADER + INVENTORY.encode()[:40])  # no half-close, no more data
        t0 = time.monotonic(); data = self.drain(s)
        self.assert_denied(data, b"timed out"); self.assertLess(time.monotonic() - t0, 8)
        self.assert_broker_gone_and_docker_untouched()

    def test_04_slow_stdin_drip_hits_the_overall_deadline(self):
        s = self.connect(); s.sendall(HEADER); stop = threading.Event(); body = INVENTORY.encode()
        def drip():
            for i in range(len(body)):
                if stop.is_set():
                    return
                try:
                    s.sendall(body[i:i + 1])
                except OSError:
                    return
                stop.wait(0.15)
        threading.Thread(target=drip, daemon=True).start()
        t0 = time.monotonic(); data = self.drain(s); stop.set()
        self.assert_denied(data, b"timed out"); self.assertLess(time.monotonic() - t0, 8)
        self.assert_broker_gone_and_docker_untouched()

    def test_05_oversized_header_and_stdin_are_denied_immediately(self):
        s = self.connect(); s.sendall(b"x" * 10000)
        self.assert_denied(self.drain(s), b"header too large")
        s = self.connect(); s.sendall(HEADER + b"y" * (1024 * 1024 + 10)); s.shutdown(socket.SHUT_WR)
        self.assert_denied(self.drain(s), b"stdin is too large")
        self.assert_broker_gone_and_docker_untouched()

    def test_06_disconnect_mid_request_leaves_nothing_behind(self):
        for payload in (b'{"argv": ["ins', HEADER + b"const c = new Mongo("):
            s = self.connect(); s.sendall(payload); s.close()
        self.assert_broker_gone_and_docker_untouched()

    def test_07_connection_limit_and_recovery_after_timeouts(self):
        slow = []
        for _ in range(4):
            s = self.connect(); s.sendall(b'{"argv"'); slow.append(s)
        deadline = time.monotonic() + 10
        while sum(1 for q in self.procs if q.poll() is None) < 4 and time.monotonic() < deadline:
            time.sleep(0.05)  # wait for the 4 broker processes to exist (bounded poll, not a race)
        refused = self.connect()  # the 5th is refused the way systemd refuses beyond MaxConnections
        self.assertEqual(self.drain(refused), b"")
        for s in slow:
            self.assert_denied(self.drain(s), b"timed out")
        r = self.shim("exec", "-i", "staging-mongo", "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin", stdin=INVENTORY.encode())
        self.assertEqual(r.returncode, 0, r.stderr)  # the next valid request succeeds after the timeouts
        self.assertIn(b'"carpet"', r.stdout)

    def test_08_slow_reader_cannot_hold_a_running_command(self):
        import docker_broker_mod as m
        from test_broker import YAML
        self.flag("dump-big")
        s = self.connect(); s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
        hdr = (json.dumps({"argv": ["exec", "-i", "staging-mongo", "sh", "-c", m.DUMP_SH]}) + "\n").encode()
        s.sendall(hdr + YAML.encode()); s.shutdown(socket.SHUT_WR)
        # never read: the broker must give up after SEND_TIMEOUT and exit
        for p in list(self.procs):
            self.assertEqual(p.wait(timeout=30), 0)
        s.close()

    def test_09_after_a_timeout_the_next_valid_request_still_works_and_errors_hide_content(self):
        s = self.connect(); s.sendall(HEADER + INVENTORY.encode()[:30]); data = self.drain(s)
        self.assert_denied(data)
        r = self.shim("exec", "staging-mongo", "mongodump", "--version")
        self.assertEqual(r.returncode, 0)

    def test_10_docker_environment_is_fixed_and_client_values_do_not_reach_it(self):
        import subprocess, sys
        env = {"PATH": os.environ["PATH"], "STOREFRONT_BACKUP_BROKER_SOCKET": self.sock_path, "DOCKER_HOST": "tcp://evil:1", "DOCKER_CONTEXT": "evil",
               "DOCKER_CONFIG": "/tmp/evil", "EVIL_MARKER": "1", "LD_PRELOAD": "/tmp/evil.so"}
        r = subprocess.run([sys.executable, os.path.join(BACKUP_DIR, "shim", "docker"), "exec", "staging-mongo", "mongodump", "--version"], env=env, capture_output=True)
        self.assertEqual(r.returncode, 0)
        seen = open(os.path.join(self.bin, "docker-env.log")).read()
        self.assertIn("DOCKER_HOST=unix:///var/run/docker.sock", seen)
        self.assertIn("DOCKER_CONTEXT=default", seen)
        self.assertIn("DOCKER_CONFIG=/nonexistent-docker-config", seen)
        for bad in ("evil", "EVIL_MARKER", "LD_PRELOAD", "BROKER_CONTAINER", "BROKER_CLIENT_USER", "BROKER_MONGO"):
            self.assertNotIn(bad, seen)


if __name__ == "__main__":
    unittest.main()
