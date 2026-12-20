import json
import os
import unittest

from fixtures import Base
from test_broker import BrokerBase
import docker_broker_mod as m

STAGING = ("staging-mongo:27017", "rsStaging")
PROD = ("storefront-mongo:27017", "rsProd")


def uri(hosts, rs, path="/admin", userinfo="test_backup:pw%21x", query=None):
    q = query if query is not None else "replicaSet=%s&authSource=admin&serverSelectionTimeoutMS=8000" % rs
    return "mongodb://%s@%s%s?%s" % (userinfo, hosts, path, q)


class UriParserTests(unittest.TestCase):
    H = m.parse_hosts(STAGING[0])
    RS = STAGING[1]

    def ok(self, u, paths=("/admin",), hosts=None, rs=None):
        return m.uri_ok(u, hosts or self.H, rs or self.RS, paths)

    def test_01_valid_staging_and_production_are_each_accepted_by_their_own_policy(self):
        self.assertTrue(m.uri_ok(uri(*STAGING), m.parse_hosts(STAGING[0]), STAGING[1]))
        self.assertTrue(m.uri_ok(uri(*PROD), m.parse_hosts(PROD[0]), PROD[1]))
        self.assertTrue(m.uri_ok(uri(PROD[0], PROD[1], path="/"), m.parse_hosts(PROD[0]), PROD[1], ("/", "/admin")))

    def test_02_cross_environment_destinations_are_rejected(self):
        self.assertFalse(m.uri_ok(uri(*PROD), m.parse_hosts(STAGING[0]), STAGING[1]))
        self.assertFalse(m.uri_ok(uri(*STAGING), m.parse_hosts(PROD[0]), PROD[1]))
        self.assertFalse(m.uri_ok(uri(PROD[0], STAGING[1]), m.parse_hosts(STAGING[0]), STAGING[1]))  # prod host, staging rs
        self.assertFalse(m.uri_ok(uri(STAGING[0], PROD[1]), m.parse_hosts(STAGING[0]), STAGING[1]))  # staging host, prod rs

    def test_03_hosts_ports_and_replica_set_must_match_exactly(self):
        bad_hosts = ["evil.example:27017", "staging-mongo:27018", "staging-mongo:27017,evil.example:27017", "evil.example:27017,staging-mongo:27017",
                     "staging-mongo:27017,staging-mongo:27017", "STAGING-MONGO:27017", "localhost:27017", "127.0.0.1:27017", "10.0.0.5:27017",
                     "[::1]:27017", "[2001:db8::1]:27017", "staging-mongo:027017", "staging-mongo:27017:1", "staging-mongo", "staging-mongo:", ":27017",
                     "staging-mongo:27017,", "staging%2Dmongo:27017", "staging-mongo:27017/", "stagíng-mongo:27017"]
        for h in bad_hosts:
            self.assertFalse(self.ok(uri(h, self.RS)), h)
        for rs in ("rsProd", "RSSTAGING", "rsStaging2", "rs", "rsStaging%20", "rsStaging;"):
            self.assertFalse(self.ok(uri(STAGING[0], rs, query="replicaSet=%s&authSource=admin&serverSelectionTimeoutMS=8000" % rs)), rs)

    def test_04_multi_host_policy_requires_the_complete_set(self):
        hosts = m.parse_hosts("a-mongo:27017,b-mongo:27017")
        self.assertTrue(m.uri_ok(uri("a-mongo:27017,b-mongo:27017", "rs0"), hosts, "rs0"))
        self.assertTrue(m.uri_ok(uri("b-mongo:27017,a-mongo:27017", "rs0"), hosts, "rs0"))  # order is not a destination difference
        for h in ("a-mongo:27017", "a-mongo:27017,b-mongo:27017,c-mongo:27017", "a-mongo:27017,c-mongo:27017"):
            self.assertFalse(m.uri_ok(uri(h, "rs0"), hosts, "rs0"), h)

    def test_05_ipv4_is_allowed_only_when_configured_ipv6_never(self):
        self.assertTrue(m.uri_ok(uri("10.1.2.3:27017", "rs0"), m.parse_hosts("10.1.2.3:27017"), "rs0"))
        self.assertFalse(m.uri_ok(uri("10.1.2.4:27017", "rs0"), m.parse_hosts("10.1.2.3:27017"), "rs0"))
        self.assertIsNone(m.parse_hosts("[::1]:27017"))
        self.assertFalse(m.uri_ok(uri("[::1]:27017", "rs0"), frozenset({"[::1]:27017"}), "rs0"))

    def test_06_misconfigured_allowlist_is_rejected(self):
        for bad in ("", "a:1,a:1", "a", "a:0", "a:65536", "a:01", ",", "a:1,,b:2", "a b:1", "[::1]:1"):
            self.assertIsNone(m.parse_hosts(bad), bad)

    def test_07_userinfo_must_be_unambiguous(self):
        for ui in ("", "test_backup", "test_backup:", ":pw", "a:b:c", "a@b:pw", "test_backup:pw%2", "test_backup:pw%zz", "test_backup:pw%2f", "te st:pw",
                   "test_backup:pw/x", "test_backup:pw?x", "test_backup:pw#x", "us\\er:pw", "üser:pw", "a:b@c"):
            self.assertFalse(self.ok(uri(STAGING[0], self.RS, userinfo=ui)), ui)
        self.assertTrue(self.ok(uri(STAGING[0], self.RS, userinfo="u.s-e_r~1:p%40ss%2FW")))

    def test_08_parameters_have_an_explicit_allowlist(self):
        base = "replicaSet=rsStaging&authSource=admin&serverSelectionTimeoutMS=8000"
        for q in (base + "&replicaSet=rsStaging", base + "&replicaSet=other", base + "&tls=false", base + "&directConnection=true", base + "&authMechanism=PLAIN",
                  base + "&appName=x", base + "&", "&" + base, "replicaSet=rsStaging&authSource=admin", "replicaSet=rsStaging&authSource=other&serverSelectionTimeoutMS=8000",
                  "replicaSet=rsStaging&authSource=admin&serverSelectionTimeoutMS=9000", "replicaSet=rsStaging&authSource=admin&serverSelectionTimeoutMS=8000?x=1",
                  "replicaSet=&authSource=admin&serverSelectionTimeoutMS=8000", "replicaSet=rsStaging&authSource=admin&serverSelectionTimeoutMS=8000#f",
                  "replicaSet=rsStaging&&authSource=admin&serverSelectionTimeoutMS=8000", "replicaSet=rsStaging&authSource=admin&serverSelectionTimeoutMS", "",
                  "replicaset=rsStaging&authSource=admin&serverSelectionTimeoutMS=8000", "replicaSet=rsStaging&authSource=ADMIN&serverSelectionTimeoutMS=8000"):
            self.assertFalse(self.ok(uri(STAGING[0], self.RS, query=q)), q)
        self.assertTrue(self.ok(uri(STAGING[0], self.RS, query="serverSelectionTimeoutMS=8000&authSource=admin&replicaSet=rsStaging")))  # order only

    def test_09_scheme_path_fragment_and_characters(self):
        good = uri(STAGING[0], self.RS)
        for u in (good.replace("mongodb://", "mongodb+srv://"), good.replace("mongodb://", "MONGODB://"), good.replace("mongodb://", "http://"), good + "#f",
                  good.replace("/admin?", "/other?"), good.replace("/admin?", "/admin/x?"), good.replace("/admin?", "?"), good.replace("/admin?", "//admin?"),
                  good + " ", " " + good, good.replace("pw", "p w"), good + "\n", good.replace("pw", 'p"w'), good.replace("pw", "p\\w"), good + "é",
                  good.replace("mongodb://", "mongodb:///"), good.replace("@", "@@"), good.replace("27017", "27017@evil.example:27017"), None, 5):
            self.assertFalse(self.ok(u), repr(u))
        self.assertFalse(self.ok(good, paths=("/",)))  # path kind is part of the template

    def test_10_stdin_template_plus_destination_both_required(self):
        script = ("const c = new Mongo(%s);\nconst r = c.getDB('admin').runCommand({listDatabases:1,nameOnly:true});\n"
                  "if (r.ok !== 1) { throw new Error('listDatabases failed'); }\n"
                  "print(JSON.stringify(r.databases.map(x => x.name).filter(x => x !== 'local').sort())); c.close();\n")
        h = m.parse_hosts(STAGING[0])
        self.assertTrue(m.stdin_ok("mongosh", (script % json.dumps(uri(*STAGING))).encode(), h, STAGING[1]))
        self.assertFalse(m.stdin_ok("mongosh", (script % json.dumps(uri(*PROD))).encode(), h, STAGING[1]))
        self.assertFalse(m.stdin_ok("mongosh", (script % json.dumps(uri("evil:27017", STAGING[1]))).encode(), h, STAGING[1]))
        self.assertFalse(m.stdin_ok("mongosh", (script % json.dumps(uri(*STAGING) + "\\u0000")).encode(), h, STAGING[1]))
        self.assertFalse(m.stdin_ok("dump", ("uri: %s\n" % json.dumps(uri(*PROD, path="/"))).encode(), h, STAGING[1]))
        self.assertTrue(m.stdin_ok("dump", ("uri: %s\n" % json.dumps(uri(*STAGING, path="/"))).encode(), h, STAGING[1]))


class UriThroughBrokerTests(BrokerBase):
    """End to end: a wrong destination never reaches docker, and the destination comes from the root-owned configuration."""
    def setUp(self):
        super().setUp()
        self.broker_env = {"BROKER_MONGO_HOSTS": STAGING[0], "BROKER_MONGO_RS": STAGING[1]}

    def mongosh(self, u):
        script = ("const c = new Mongo(%s);\nconst r = c.getDB('admin').runCommand({listDatabases:1,nameOnly:true});\n"
                  "if (r.ok !== 1) { throw new Error('listDatabases failed'); }\n"
                  "print(JSON.stringify(r.databases.map(x => x.name).filter(x => x !== 'local').sort())); c.close();\n") % json.dumps(u)
        return self.shim("exec", "-i", self.CONTAINER, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin", stdin=script.encode())

    def test_01_configured_destination_is_accepted_others_are_not_and_docker_stays_untouched(self):
        self.assertEqual(self.mongosh(uri(*STAGING)).returncode, 0)
        before = len(self.docker_log())
        for bad in (uri(*PROD), uri("evil.example:27017", STAGING[1]), uri(STAGING[0], "rsProd"), uri("staging-mongo:27017,evil:1", STAGING[1]),
                    uri(STAGING[0], STAGING[1], userinfo="a:b@c")):
            r = self.mongosh(bad)
            self.assertEqual(r.returncode, 126)
            self.assertIn(b"allowed MongoDB destination", r.stderr)
            self.assertNotIn(b"pw%21x", r.stdout + r.stderr)  # request content is never echoed
            self.assertNotIn(b"evil", r.stdout + r.stderr)
        self.assertEqual(len(self.docker_log()), before)

    def test_02_broker_without_a_valid_destination_denies_everything(self):
        for env in ({"BROKER_MONGO_HOSTS": "", "BROKER_MONGO_RS": "rs0"}, {"BROKER_MONGO_HOSTS": "a:1", "BROKER_MONGO_RS": ""},
                    {"BROKER_MONGO_HOSTS": "[::1]:1", "BROKER_MONGO_RS": "rs0"}, {"BROKER_MONGO_HOSTS": "a:1,a:1", "BROKER_MONGO_RS": "rs0"}):
            self.broker_env = env
            r = self.shim("inspect", self.CONTAINER)
            self.assertEqual(r.returncode, 126, env)
            self.assertIn(b"not configured", r.stderr)
        self.assertEqual(self.docker_log(), [])

    def test_03_units_bind_different_destinations_per_environment(self):
        import re
        d = os.path.join(os.path.dirname(__file__), "..", "..", "..", "deploy", "systemd")
        vals = {}
        for env in ("production", "staging"):
            t = open(os.path.join(d, "storefront-backup-broker-%s.service" % env)).read()
            vals[env] = (re.search(r"BROKER_MONGO_HOSTS=(\S+)", t).group(1), re.search(r"BROKER_MONGO_RS=(\S+)", t).group(1))
            self.assertIsNotNone(m.parse_hosts(vals[env][0]))
            self.assertIn("BROKER_CLIENT_USER=storefront-backup-" + env, t)
        self.assertNotEqual(vals["production"][0], vals["staging"][0])
        self.assertTrue(set(vals["production"][0].split(",")).isdisjoint(vals["staging"][0].split(",")))


if __name__ == "__main__":
    unittest.main()
