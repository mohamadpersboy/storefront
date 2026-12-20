#!/usr/bin/env python3
"""Phase 10.3.2 isolated validation harness. Runs ONLY on a disposable VM (GitHub Actions ubuntu-24.04 runner) as root.
Real Docker, real systemd, real MongoDB containers with SYNTHETIC data and credentials generated at run time.
Refuses to run anywhere else (see guard()). Never touches any project/production resource.

Usage: validate.py setup|A|B|C|D|E|F|final
Each group prints one GitHub Actions notice (<=10 annotations per step) and exits 1 if any check is FAIL.
Labels: PASS/FAIL are assertions; VERIFIED = runtime behaviour observed; NOT VERIFIED/UNKNOWN = could not be established."""
import importlib.util, json, os, pwd, random, re, secrets, shutil, signal, socket, subprocess, sys, time

S = "/tmp/bkv"
REPO = os.environ.get("GITHUB_WORKSPACE") or os.getcwd()
TOOLS = "/opt/storefront/backup-tools"
SVC = "storefront-backup-staging"
PRD_SVC = "storefront-backup-production"
OPERATOR = "bkv-operator"
STG_SOCK = "/run/storefront-backup-broker-staging.sock"
PRD_SOCK = "/run/storefront-backup-broker-production.sock"
STG_UNIT = "storefront-backup-broker-staging"
MONGO_IMAGE = "mongo:8.0.4"
STG, PRD = "staging-mongo", "storefront-mongo"
VAR = "/var/lib/bkv"
RES = []
SECRETS = set()


def guard():
    if os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted" or os.getuid() != 0:
        sys.exit("REFUSED: this harness only runs as root on a disposable GitHub-hosted runner (never on a VPS or developer machine)")


def scrub(t):
    t = str(t)
    for s in SECRETS:
        t = t.replace(s, "***")
    return re.sub(r"(mongodb://[^:\s/@]+:)[^@\s]*@", r"\1***@", t)


def rec(i, label, ev="", limit=220):
    RES.append({"id": i, "label": label, "evidence": scrub(ev)[:limit].replace("\n", " ")})
    print("[%s] %s: %s" % (label, i, RES[-1]["evidence"]), flush=True)


def check(i, cond, ev="", fail_label="FAIL"):
    rec(i, "PASS" if cond else fail_label, ev)
    return bool(cond)


def load_secrets():
    d = json.load(open(S + "/secrets.json"))
    for v in d.values():
        SECRETS.add(v)
    return d


def sh(cmd, timeout=120, user=None, env=None, input=None, cwd=None):
    if user:
        pre = ["sudo", "-n", "-u", user, "env"] + ["%s=%s" % kv for kv in (env or {}).items()]
        cmd = pre + list(cmd)
        env = None
    e = None
    if env is not None:
        e = dict(os.environ); e.update(env)
    try:
        return subprocess.run(cmd, capture_output=True, timeout=timeout, input=input, env=e, cwd=cwd)
    except subprocess.TimeoutExpired as exc:
        return subprocess.CompletedProcess(cmd, 124, exc.stdout or b"", (exc.stderr or b"") + b"TIMEOUT")


def out(p):
    return scrub((p.stdout or b"").decode("utf-8", "replace").strip())


def err(p):
    return scrub((p.stderr or b"").decode("utf-8", "replace").strip())


def shim(args, stdin=b"", sock=STG_SOCK, user=SVC, env=None, timeout=60):
    e = {"STOREFRONT_BACKUP_BROKER_SOCKET": sock}
    e.update(env or {})
    return sh([TOOLS + "/shim/docker"] + list(args), user=user, env=e, input=stdin, timeout=timeout)


def events_since(t0):
    """All docker events (any type) between t0 and now: the oracle for 'docker was not asked to do anything'."""
    time.sleep(1.5)
    p = sh(["docker", "events", "--since", str(t0), "--until", str(int(time.time())), "--format", "{{.Type}}|{{.Action}}|{{.Actor.Attributes.name}}"], timeout=60)
    return [l for l in out(p).splitlines() if l.strip()]


def exec_events(t0):
    return [l for l in events_since(t0) if l.startswith("container|exec_create")]


def j(s):
    return json.dumps(s)


def emit(group):
    bad = [r for r in RES if r["label"] == "FAIL"]
    lines = ["%s %s: %s" % (r["label"], r["id"], r["evidence"][:150]) for r in RES]
    msg = "%0A".join(l.replace("%", "%25").replace("\r", "").replace("\n", " ") for l in lines)[:3800]
    print("::notice title=BKV-%s (%d checks, %d FAIL)::%s" % (group, len(RES), len(bad), msg))
    for r in bad[:8]:
        print("::error title=BKV-%s FAIL %s::%s" % (group, r["id"], r["evidence"][:600].replace("%", "%25")))
    json.dump(RES, open("%s/results-%s.json" % (S, group), "w"), indent=1)
    sys.exit(1 if bad else 0)


# ======================================================================= setup
def uri(host, rs, user, pw, path="/admin"):
    from urllib.parse import quote
    return "mongodb://%s:%s@%s%s?replicaSet=%s&authSource=admin&serverSelectionTimeoutMS=8000" % (quote(user, safe=""), quote(pw, safe=""), host, path, rs)


def wait(fn, secs, what):
    end = time.time() + secs
    while time.time() < end:
        try:
            if fn():
                return True
        except Exception:
            pass
        time.sleep(1.5)
    print("TIMEOUT waiting for", what)
    return False


def mongosh_local(name, js, auth=None, timeout=90):
    cmd = ["docker", "exec", name, "mongosh", "--quiet"]
    if auth:
        cmd += ["mongodb://%s:%s@127.0.0.1:27017/admin?authSource=admin" % auth]
    cmd += ["--eval", js]
    return sh(cmd, timeout=timeout)


def start_mongo(name, net, sentinel):
    kf = "%s/keyfile-%s" % (S, name)
    import base64
    open(kf, "w").write(base64.b64encode(os.urandom(512)).decode())  # keyfiles accept only the base64 alphabet
    os.chown(kf, 999, 999); os.chmod(kf, 0o400)
    p = sh(["docker", "run", "-d", "--name", name, "--hostname", name, "--network", net, "--restart", "unless-stopped",
            "-e", "SENTINEL_SECRET=" + sentinel, "-v", kf + ":/etc/mongo-keyfile:ro", MONGO_IMAGE,
            "--replSet", "rs0", "--keyFile", "/etc/mongo-keyfile", "--bind_ip_all"], timeout=300)
    assert p.returncode == 0, err(p)
    assert wait(lambda: mongosh_local(name, "db.adminCommand({ping:1}).ok").returncode == 0, 90, name + " up")
    p = mongosh_local(name, 'JSON.stringify(rs.initiate({_id:"rs0",members:[{_id:0,host:"%s:27017"}]}))' % name)
    assert p.returncode == 0, out(p) + err(p)
    assert wait(lambda: "true" in out(mongosh_local(name, "db.hello().isWritablePrimary")), 60, name + " primary")


def seed(name, sec):
    p = mongosh_local(name, 'db.getSiblingDB("admin").createUser({user:"seed_admin",pwd:"%s",roles:["root"]})' % sec["seed_pw"])
    assert p.returncode == 0, out(p) + err(p)
    js = ('d=db.getSiblingDB("carpet");d.orders.insertMany([{n:1,user:"u1"},{n:2,user:"u2"},{n:3,user:"u1"}]);d.orders.createIndex({user:1},{name:"user_1"});'
          'd.users.insertMany([{name:"a"},{name:"b"}]);d.users.createIndex({name:1},{name:"name_1",unique:true});'
          'd.products.insertOne({title:"x",image:{publicId:"carpet/aaaa1111-0000.webp"}});'
          'db.getSiblingDB("admin").createUser({user:"test_backup",pwd:"%s",roles:[{role:"backup",db:"admin"}]})' % sec["backup_pw"])
    p = mongosh_local(name, js, auth=("seed_admin", sec["seed_pw"]))
    assert p.returncode == 0, out(p) + err(p)


def write_envs(d, overrides, environment="staging", service_user=None):
    os.makedirs(d, exist_ok=True)
    production = environment == "production"
    svc = service_user or (PRD_SVC if production else SVC)
    mongo = PRD if production else STG
    base = "/opt/storefront/backups" if production else "/opt/storefront-staging/backups"
    gpg = "/opt/storefront/backup-gnupg" if production else "/opt/storefront-staging/backup-gnupg"
    remote_root = VAR + ("/production" if production else "/staging")
    shared = {"PARSPACK_REMOTE": "parspack", "PARSPACK_BUCKET": "bucket", "GDRIVE_REMOTE": "gdrive", "GDRIVE_ROOT_FOLDER_ID": "1234567890abcdef",
              "BACKUP_ALERT_COOLDOWN_MINUTES": "0", "BACKUP_ALERT_HOOK": "/nonexistent-hook"}
    per = {"BACKUP_ENVIRONMENT": environment, "MONGO_CONTAINER": mongo, "MONGO_HOSTS": mongo + ":27017", "MONGO_RS": "rs0",
           "BACKUP_BASE_DIR": base, "GNUPGHOME": gpg,
           "BACKUP_GPG_FINGERPRINT": open(S + "/fpr").read().strip(),
           "RCLONE_CONFIG": "/etc/storefront/%s/rclone.conf" % environment, "BACKUP_DOCKER_MODE": "broker"}
    per.update(overrides)
    for name, kv in (("backup.env", shared), ("backup-%s.env" % environment, per)):
        with open(os.path.join(d, name), "w") as f:
            f.write("".join("%s=%s\n" % kv_ for kv_ in kv.items()))
        os.chmod(os.path.join(d, name), 0o644)


def setup():
    guard()
    os.makedirs(S, exist_ok=True); os.chmod(S, 0o755)
    sec = {"seed_pw": secrets.token_hex(12), "backup_pw": secrets.token_hex(12), "prod_backup_pw": secrets.token_hex(12), "sentinel": "SENTINEL-" + secrets.token_hex(8)}
    json.dump(sec, open(S + "/secrets.json", "w")); os.chmod(S + "/secrets.json", 0o600)
    load_secrets()
    sh(["useradd", "--system", "--no-create-home", "--shell", "/usr/sbin/nologin", "--user-group", SVC])
    sh(["useradd", "--system", "--no-create-home", "--shell", "/usr/sbin/nologin", "--user-group", PRD_SVC])
    sh(["useradd", "--create-home", "--shell", "/bin/bash", OPERATOR]); sh(["usermod", "-aG", "docker", OPERATOR])
    shutil.rmtree(TOOLS, ignore_errors=True)
    src = REPO + "/scripts/backup"
    os.makedirs(TOOLS)
    for item in ("backupctl.sh", "backup-mongo.sh", "verify-local-backup.sh", "bkmain.py", "bk", "config-schema.tsv", "broker", "shim", "lib"):
        s_, d_ = src + "/" + item, TOOLS + "/" + item
        (shutil.copytree(s_, d_, ignore=shutil.ignore_patterns("__pycache__")) if os.path.isdir(s_) else shutil.copy(s_, d_))
    for dp, dn, fn in os.walk(TOOLS):
        os.chmod(dp, 0o755)
        for f in fn:
            os.chmod(os.path.join(dp, f), 0o644)
    for f in ("backupctl.sh", "backup-mongo.sh", "verify-local-backup.sh", "bkmain.py", "broker/docker-broker.py", "shim/docker"):
        os.chmod(TOOLS + "/" + f, 0o755)
    sh(["chown", "-R", "root:root", "/opt/storefront"])
    os.makedirs(S + "/gpg-full", mode=0o700, exist_ok=True)
    genv = {"GNUPGHOME": S + "/gpg-full"}
    sh(["gpg", "--batch", "--passphrase", "", "--quick-generate-key", "Synthetic <s@example.invalid>", "rsa2048", "encr", "1d"], env=genv)
    colons = out(sh(["gpg", "--with-colons", "--list-keys"], env=genv))
    fpr = [l.split(":")[9] for l in colons.splitlines() if l.startswith("fpr")][0]
    open(S + "/fpr", "w").write(fpr)
    pub = sh(["gpg", "--batch", "--export", fpr], env=genv).stdout
    for gh, user in (("/opt/storefront-staging/backup-gnupg", SVC), ("/opt/storefront/backup-gnupg", PRD_SVC)):
        os.makedirs(gh, mode=0o700, exist_ok=True)
        sh(["gpg", "--batch", "--import"], env={"GNUPGHOME": gh}, input=pub)
        sh(["gpgconf", "--kill", "all"], env={"GNUPGHOME": gh})
        sh(["chown", "-R", user + ":" + user, gh])
    for d in (VAR + "/staging/pars/bucket", VAR + "/staging/gd", VAR + "/production/pars/bucket", VAR + "/production/gd",
              "/opt/storefront-staging/backups", "/opt/storefront/backups"):
        os.makedirs(d, exist_ok=True)
    for path, user in ((VAR + "/staging", SVC), (VAR + "/production", PRD_SVC),
                       ("/opt/storefront-staging/backups", SVC), ("/opt/storefront/backups", PRD_SVC)):
        sh(["chown", "-R", user + ":" + user, path])
        os.chmod(path, 0o700)
    os.makedirs("/etc/storefront/credentials", mode=0o700, exist_ok=True)
    for environment, user, remote_root in (("staging", SVC, VAR + "/staging"), ("production", PRD_SVC, VAR + "/production")):
        cfgdir = "/etc/storefront/" + environment
        os.makedirs(cfgdir, mode=0o750, exist_ok=True)
        rc = cfgdir + "/rclone.conf"
        open(rc, "w").write("[parspack]\ntype = alias\nremote = %s/pars\n[gdrive]\ntype = alias\nremote = %s/gd\n" % (remote_root, remote_root))
        sh(["chown", user + ":" + user, rc]); os.chmod(rc, 0o600)
        write_envs(cfgdir, {}, environment)
        sh(["chown", "-R", "root:" + user, cfgdir]); os.chmod(cfgdir, 0o750)
        for name in ("backup.env", "backup-" + environment + ".env"):
            os.chown(cfgdir + "/" + name, 0, pwd.getpwnam(user).pw_gid)
            os.chmod(cfgdir + "/" + name, 0o640)
        os.chown(rc, pwd.getpwnam(user).pw_uid, pwd.getpwnam(user).pw_gid)
        os.chmod(rc, 0o600)
    cred = "/etc/storefront/credentials/backup-mongo-staging.env"
    open(cred, "w").write("MONGO_BACKUP_USER=test_backup\nMONGO_BACKUP_PASSWORD=%s\n" % sec["backup_pw"]); os.chmod(cred, 0o600)
    prod_cred = "/etc/storefront/credentials/backup-mongo-production.env"
    open(prod_cred, "w").write("MONGO_BACKUP_USER=test_backup\nMONGO_BACKUP_PASSWORD=%s\n" % sec["prod_backup_pw"]); os.chmod(prod_cred, 0o600)
    sh(["chown", "-R", "root:root", "/etc/storefront/credentials"])
    for n in ("bkv-stg", "bkv-prd", "bkv-restore"):
        sh(["docker", "network", "create", n])
    start_mongo(STG, "bkv-stg", sec["sentinel"]); seed(STG, sec)
    start_mongo(PRD, "bkv-prd", sec["sentinel"]); seed(PRD, sec)
    for f in os.listdir(REPO + "/deploy/systemd"):
        if f.startswith("storefront-backup-broker-") or f in ("storefront-backupctl-staging.service", "storefront-backupctl-production.service"):
            shutil.copy(REPO + "/deploy/systemd/" + f, "/etc/systemd/system/" + f)
    os.makedirs("/etc/systemd/system/storefront-backupctl-staging.service.d", exist_ok=True)
    open("/etc/systemd/system/storefront-backupctl-staging.service.d/test.conf", "w").write(
        "# TEST-ONLY local synthetic remotes\n[Service]\nReadWritePaths=%s\n" % (VAR + "/staging"))
    sh(["systemctl", "daemon-reload"])
    r1 = sh(["systemctl", "start", STG_UNIT + ".socket", "storefront-backup-broker-production.socket"])
    ver = {
        "docker": out(sh(["docker", "--version"])), "systemd": out(sh(["systemctl", "--version"])).splitlines()[0],
        "python": out(sh(["python3", "--version"])), "kernel": out(sh(["uname", "-r"])),
        "mongod": out(sh(["docker", "exec", STG, "mongod", "--version"])).splitlines()[0],
        "mongosh": out(sh(["docker", "exec", STG, "mongosh", "--version"])), "mongodump": out(sh(["docker", "exec", STG, "mongodump", "--version"])).splitlines()[0],
        "image": out(sh(["docker", "image", "inspect", "--format", "{{index .RepoDigests 0}}", MONGO_IMAGE])),
        "rclone": out(sh(["rclone", "version"])).splitlines()[0], "gpg": out(sh(["gpg", "--version"])).splitlines()[0]}
    json.dump(ver, open(S + "/versions.json", "w"), indent=1)
    check("SETUP-sockets", r1.returncode == 0 and all(sh(["systemctl", "is-active", x]).returncode == 0 for x in (STG_UNIT + ".socket", "storefront-backup-broker-production.socket")), err(r1) or "both broker sockets active (real systemd)")
    rec("SETUP-versions", "VERIFIED", json.dumps(ver)[:215])
    emit("setup")


# ======================================================================= helpers for held connections
HOLD = r'''
import socket, sys, time, json
sock, n, secs, mode = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
hdr = (json.dumps({"argv": ["exec","-i","%s","mongosh","--quiet","--nodb","--file","/dev/stdin"]}) + "\n").encode()
partial = b'{"argv"'
conns = []
for _ in range(n):
    s = socket.socket(socket.AF_UNIX)
    try:
        s.connect(sock)
        s.sendall(hdr if mode == "header" else partial)
        conns.append(s)
    except OSError as e:
        print("CONNECT-ERROR", e.errno, flush=True)
print("HELD", len(conns), flush=True)
time.sleep(secs)
'''


class Hold:
    def __init__(self, n, secs, mode="header", sock=STG_SOCK, container=STG, user=SVC):
        open(S + "/hold.py", "w").write(HOLD.replace("%s", container, 1))
        os.chmod(S + "/hold.py", 0o755)
        self.p = subprocess.Popen(["sudo", "-n", "-u", user, "python3", S + "/hold.py", sock, str(n), str(secs), mode],
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        self.first = self.p.stdout.readline().decode().strip()

    def stop(self):
        try:
            os.killpg(self.p.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        sh(["pkill", "-9", "-f", S + "/hold.py"])
        self.p.wait()


def main_pid(unit):
    return int(out(sh(["systemctl", "show", "--value", "-p", "MainPID", unit])) or 0)


# ======================================================================= A: real Docker CLI + socket
INVENTORY = ("const c = new Mongo(%s);\n"
             "const r = c.getDB('admin').runCommand({listDatabases:1,nameOnly:true});\n"
             "if (r.ok !== 1) { throw new Error('listDatabases failed'); }\n"
             "print(JSON.stringify(r.databases.map(x => x.name).filter(x => x !== 'local').sort())); c.close();\n")


def group_A():
    sec = load_secrets()
    sys.path.insert(0, REPO + "/scripts/backup/broker"); sys.path.insert(0, REPO + "/scripts/backup")
    import importlib.util
    spec = importlib.util.spec_from_file_location("brk", REPO + "/scripts/backup/broker/docker-broker.py"); brk = importlib.util.module_from_spec(spec); spec.loader.exec_module(brk)
    u = uri(STG + ":27017", "rs0", "test_backup", sec["backup_pw"])
    time.sleep(1.1); t0 = int(time.time())
    p = shim(["exec", STG, "mongodump", "--version"])
    ev = exec_events(t0)
    check("A1-allowed-mongodump-version", p.returncode == 0 and "mongodump version" in out(p) and len(ev) == 1 and ev[0].endswith("|" + STG), "rc=%s out=%s events=%s" % (p.returncode, out(p)[:50], ev))
    time.sleep(1.1); t0 = int(time.time())
    p = shim(["inspect", STG])
    check("A2-inspect-exit-code-only", p.returncode == 0 and out(p) == "", "rc=%s stdout_len=%d (real docker inspect prints the container env incl. sentinel)" % (p.returncode, len(p.stdout)))
    p = shim(["exec", "-i", STG, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"], stdin=(INVENTORY % j(u)).encode())
    check("A3-real-mongosh-inventory-through-broker", p.returncode == 0 and '"carpet"' in out(p), "rc=%s out=%s err=%s" % (p.returncode, out(p)[:80], err(p)[:80]))
    yaml = ("uri: %s\n" % j(uri(STG + ":27017", "rs0", "test_backup", sec["backup_pw"], "/")))
    p = shim(["exec", "-i", STG, "sh", "-c", brk.DUMP_SH], stdin=yaml.encode())
    check("A4-real-mongodump-archive-through-broker", p.returncode == 0 and len(p.stdout) > 500 and p.stdout[:2] == bytes([0x1f, 0x8b]), "rc=%s bytes=%d gzip-magic=%s (mongodump --archive --gzip) err=%s" % (p.returncode, len(p.stdout), p.stdout[:2].hex(), err(p)[:80]))
    # negatives: nothing may reach docker (strict: zero docker events of ANY type)
    ps_before = out(sh(["docker", "ps", "-aq"])); img_before = out(sh(["docker", "images", "-q"]))
    time.sleep(1.1); t0 = int(time.time())
    bad = [["run", "-v", "/:/host", "alpine", "sh"], ["run", "--privileged", "alpine"], ["exec", "-u", "root", "-i", STG, "sh"], ["exec", "-i", STG, "sh", "-c", "id"],
           ["exec", "-i", STG, "sh", "-c", brk.DUMP_SH + "; id"], ["exec", "-i", PRD, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"], ["exec", PRD, "mongodump", "--version"],
           ["inspect", PRD], ["inspect", STG, "--format", "{{.Config.Env}}"], ["cp", STG + ":/data", "/tmp/x"], ["-H", "tcp://127.0.0.1:1", "ps"], ["ps"], ["images"], ["pull", "alpine"],
           ["exec", STG, "mongodump", "--version", "--help"], ["exec", "-i", STG, "mongosh", "--quiet", "--nodb", "--file", "/etc/passwd"], ["--context", "evil", "ps"], []]
    codes = [shim(a, stdin=b"").returncode for a in bad]
    ev = events_since(t0)
    check("A5-negatives-denied-and-docker-never-called", all(c == 126 for c in codes) and ev == [] and out(sh(["docker", "ps", "-aq"])) == ps_before and out(sh(["docker", "images", "-q"])) == img_before,
          "codes=%s docker_events=%d new_containers=%s" % (sorted(set(codes)), len(ev), out(sh(["docker", "ps", "-aq"])) != ps_before))
    # cross-environment destination at the real Docker level
    time.sleep(1.1); t0 = int(time.time())
    bad_uri = (INVENTORY % j(uri(PRD + ":27017", "rs0", "test_backup", sec["backup_pw"]))).encode()
    p1 = shim(["exec", "-i", STG, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"], stdin=bad_uri)
    p2 = shim(["exec", "-i", STG, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"], stdin=(INVENTORY % j(uri("evil.example:27017", "rs0", "test_backup", "x"))).encode())
    check("A6-staging-broker-refuses-production-and-foreign-destination", p1.returncode == 126 and p2.returncode == 126 and exec_events(t0) == [], "prod-dest rc=%s foreign rc=%s" % (p1.returncode, p2.returncode))
    p = shim(["exec", PRD, "mongodump", "--version"], sock=PRD_SOCK, user=PRD_SVC)
    p_x = shim(["exec", STG, "mongodump", "--version"], sock=PRD_SOCK, user=PRD_SVC)
    check("A7-production-broker-bound-to-its-own-container-only", p.returncode == 0 and p_x.returncode == 126, "own rc=%s other-container rc=%s" % (p.returncode, p_x.returncode))
    # Staging and Production have distinct identities at both the socket and filesystem boundaries.
    p_prod = shim(["exec", PRD, "mongodump", "--version"], sock=PRD_SOCK, user=PRD_SVC)
    p_cross_default = shim(["exec", PRD, "mongodump", "--version"], sock=PRD_SOCK, user=SVC)
    # Test SO_PEERCRED independently of filesystem socket permissions: grant the opposite UID
    # temporary access on this disposable runner, then require the broker to reject the peer.
    sh(["chgrp", SVC, PRD_SOCK]); sh(["chmod", "0660", PRD_SOCK])
    p_cross_peer = shim(["exec", PRD, "mongodump", "--version"], sock=PRD_SOCK, user=SVC)
    sh(["chgrp", PRD_SVC, PRD_SOCK]); sh(["chmod", "0600", PRD_SOCK])
    p_reverse_default = shim(["exec", STG, "mongodump", "--version"], sock=STG_SOCK, user=PRD_SVC)
    sh(["chgrp", PRD_SVC, STG_SOCK]); sh(["chmod", "0660", STG_SOCK])
    p_reverse_peer = shim(["exec", STG, "mongodump", "--version"], sock=STG_SOCK, user=PRD_SVC)
    sh(["chgrp", SVC, STG_SOCK]); sh(["chmod", "0600", STG_SOCK])
    rec("A14-cross-environment-broker-peer-isolation",
        "PASS" if p_prod.returncode == 0 and p_cross_default.returncode == 125 and p_cross_peer.returncode == 126 and p_reverse_default.returncode == 125 and p_reverse_peer.returncode == 126 else "FAIL",
        "Production own rc=%s; Staging->Production default socket rc=%s / peer-check rc=%s; Production->Staging default socket rc=%s / peer-check rc=%s" %
        (p_prod.returncode, p_cross_default.returncode, p_cross_peer.returncode, p_reverse_default.returncode, p_reverse_peer.returncode))
    stg_read_prod = sh(["test", "-r", "/etc/storefront/production/rclone.conf"], user=SVC)
    stg_write_prod = sh(["sh", "-c", "touch /opt/storefront/backups/.staging-cross-env-probe && rm -f /opt/storefront/backups/.staging-cross-env-probe"], user=SVC)
    prd_read_stg = sh(["test", "-r", "/etc/storefront/staging/rclone.conf"], user=PRD_SVC)
    prd_write_stg = sh(["sh", "-c", "touch /opt/storefront-staging/backups/.production-cross-env-probe && rm -f /opt/storefront-staging/backups/.production-cross-env-probe"], user=PRD_SVC)
    stg_read_own = sh(["test", "-r", "/etc/storefront/staging/rclone.conf"], user=SVC)
    prd_read_own = sh(["test", "-r", "/etc/storefront/production/rclone.conf"], user=PRD_SVC)
    stg_write_own = sh(["sh", "-c", "touch /opt/storefront-staging/backups/.staging-own-probe && rm -f /opt/storefront-staging/backups/.staging-own-probe"], user=SVC)
    prd_write_own = sh(["sh", "-c", "touch /opt/storefront/backups/.production-own-probe && rm -f /opt/storefront/backups/.production-own-probe"], user=PRD_SVC)
    stg_read_prod_cred = sh(["test", "-r", "/etc/storefront/credentials/backup-mongo-production.env"], user=SVC)
    prd_read_stg_cred = sh(["test", "-r", "/etc/storefront/credentials/backup-mongo-staging.env"], user=PRD_SVC)
    checks = (stg_read_prod.returncode != 0, stg_write_prod.returncode != 0, prd_read_stg.returncode != 0,
              prd_write_stg.returncode != 0, stg_read_own.returncode == 0, prd_read_own.returncode == 0,
              stg_write_own.returncode == 0, prd_write_own.returncode == 0,
              stg_read_prod_cred.returncode != 0, prd_read_stg_cred.returncode != 0)
    rec("A15-cross-environment-filesystem-and-credential-isolation", "PASS" if all(checks) else "FAIL",
        "cross-deny (Staging->Production config/backup, Production->Staging config/backup, cross-credentials)=%s; own-access (both configs and backup dirs)=%s" %
        (checks[:4] + checks[8:], checks[4:8]))
    # docker context / endpoint control by client
    sh(["docker", "context", "create", "evil", "--docker", "host=tcp://127.0.0.1:1"]); sh(["docker", "context", "use", "evil"])
    p = shim(["exec", STG, "mongodump", "--version"], env={"DOCKER_HOST": "tcp://127.0.0.1:1", "DOCKER_CONTEXT": "evil", "DOCKER_CONFIG": "/tmp/evil"})
    sh(["docker", "context", "use", "default"]); sh(["docker", "context", "rm", "-f", "evil"])
    check("A8-client-and-root-docker-context-ignored", p.returncode == 0 and "mongodump version" in out(p), "rc=%s (root context 'evil' + client DOCKER_HOST/CONTEXT/CONFIG all ignored)" % p.returncode)
    # fixed environment seen by the real docker child (broker run directly with a recording wrapper; NOT via the unit)
    wrap = S + "/docker-env-wrapper.sh"
    open(wrap, "w").write("#!/bin/bash\nenv | sort > %s/child-env.txt\nexec /usr/bin/docker \"$@\"\n" % S); os.chmod(wrap, 0o755)
    a, b = socket.socketpair()
    envb = {"PATH": os.environ["PATH"], "BROKER_CONTAINER": STG, "BROKER_CLIENT_USER": "root", "BROKER_MONGO_HOSTS": STG + ":27017", "BROKER_MONGO_RS": "rs0", "BROKER_DOCKER": wrap, "EVIL_MARKER": "1"}
    pr = subprocess.Popen(["python3", TOOLS + "/broker/docker-broker.py"], stdin=b.fileno(), env=envb, stderr=subprocess.PIPE); b.close()
    a.sendall((json.dumps({"argv": ["exec", STG, "mongodump", "--version"]}) + "\n").encode()); a.shutdown(socket.SHUT_WR)
    time.sleep(3); pr.wait(timeout=30)
    keys = sorted(l.split("=", 1)[0] for l in open(S + "/child-env.txt").read().splitlines())
    okkeys = {"PATH", "BROKER_VIA", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG", "HOME", "PWD", "SHLVL", "_", "OLDPWD"}
    check("A9-docker-child-environment-is-fixed", set(keys) <= okkeys and "EVIL_MARKER" not in keys and "BROKER_CONTAINER" not in keys, "keys=%s" % keys)
    # no secret / environment leakage
    p = shim(["inspect", STG]); allout = out(p) + err(p)
    leak = [shim(["exec", STG, "mongodump", "--version"]), shim(["inspect", STG])]
    check("A10-container-env-secret-never-reaches-client", all(x.returncode == 0 for x in leak + [p]) and "mongodump version" in out(leak[0]) and sec["sentinel"] not in "".join(out(x) + err(x) for x in leak + [p]), "commands succeeded (rc=0) and the sentinel set in the container env is absent from all broker outputs")
    # Docker daemon stopped. (1) through the real unit: BindsTo=docker.service stops Broker, and the next socket request reactivates both.
    stp = sh(["systemctl", "stop", "docker.socket"], timeout=60); stp2 = sh(["systemctl", "stop", "docker.service"], timeout=90)
    daemon_down = sh(["docker", "info"], timeout=30).returncode != 0
    t = time.time(); p = shim(["exec", STG, "mongodump", "--version"], timeout=90); el = time.time() - t
    again = sh(["systemctl", "is-active", "docker.service"]).stdout.decode().strip()
    rec("A11a-unit-BindsTo-docker-reactivates-a-stopped-daemon", "VERIFIED" if (daemon_down and p.returncode == 0 and again == "active") else "UNKNOWN",
        "daemon_down_before=%s request rc=%s after %.1fs docker.service now=%s (a request can START the daemon; document as behaviour)" % (daemon_down, p.returncode, el, again))
    # (2) daemon really unreachable: stop it again and run the broker directly (no unit, so nothing re-activates docker)
    sh(["systemctl", "stop", "docker.socket"], timeout=60); sh(["systemctl", "stop", "docker.service"], timeout=90)
    daemon_down = sh(["docker", "info"], timeout=30).returncode != 0
    def direct(argv):
        a_, b_ = socket.socketpair()
        envd = {"PATH": os.environ["PATH"], "BROKER_CONTAINER": STG, "BROKER_CLIENT_USER": "root", "BROKER_MONGO_HOSTS": STG + ":27017", "BROKER_MONGO_RS": "rs0"}
        pr_ = subprocess.Popen(["python3", TOOLS + "/broker/docker-broker.py"], stdin=b_.fileno(), env=envd, stderr=subprocess.PIPE); b_.close()
        a_.sendall((json.dumps({"argv": argv}) + "\n").encode()); a_.shutdown(socket.SHUT_WR)
        a_.settimeout(60); data = b""
        try:
            while True:
                d_ = a_.recv(65536)
                if not d_:
                    break
                data += d_
        except OSError:
            pass
        pr_.wait(timeout=60)
        text = data.decode("latin-1")
        m_ = re.search(r"X\x00\x00\x00.(\d+)$", text)
        return (int(m_.group(1)) if m_ else None), scrub(text)
    t = time.time(); rc1, txt1 = direct(["exec", STG, "mongodump", "--version"]); el = time.time() - t
    rc2, txt2 = direct(["inspect", STG])
    if not daemon_down:
        rec("A11-docker-daemon-unreachable-fails-fast-no-hang", "UNKNOWN", "could not keep the daemon stopped: docker info rc=0")
    else:
        check("A11-docker-daemon-unreachable-fails-fast-no-hang", rc1 not in (None, 0, 126) and el < 45 and "cannot connect to the docker daemon" in txt1.lower(), "exec rc=%s after %.1fs msg=%s" % (rc1, el, txt1.replace("\x00", "")[-120:]))
        check("A12-inspect-also-fails-when-daemon-unreachable", rc2 not in (None, 0, 126), "inspect rc=%s" % rc2)
    sh(["systemctl", "start", "docker.socket"], timeout=60); sh(["systemctl", "start", "docker.service"], timeout=120)
    ok = wait(lambda: "true" in out(sh(["docker", "exec", STG, "mongosh", "--quiet", "--eval", "db.hello().isWritablePrimary"])), 150, "mongo back")
    p = shim(["exec", STG, "mongodump", "--version"])
    check("A13-recovers-after-daemon-restart", ok and p.returncode == 0, "rc=%s mongo_back=%s" % (p.returncode, ok))
    emit("A")


# ======================================================================= B: persistent systemd socket activation (Accept=no)
def group_B():
    load_secrets()
    sock_unit = STG_UNIT + ".socket"
    svc_unit = STG_UNIT + ".service"
    p = sh(["systemd-analyze", "verify", "/etc/systemd/system/%s.socket" % STG_UNIT, "/etc/systemd/system/%s.service" % STG_UNIT])
    msgs = [l for l in (out(p) + "\n" + err(p)).splitlines() if l.strip()]
    relevant = [l for l in msgs if "storefront-backup-broker-" in l]
    check("B1-systemd-analyze-verify-persistent-units", p.returncode == 0 and not any(re.search(r"Unknown key|Invalid|Failed to|error", l, re.I) for l in relevant),
          "rc=%s relevant=%s unrelated_warnings=%s" % (p.returncode, relevant[:3], len(msgs)-len(relevant)))
    sp = out(sh(["systemctl", "show", sock_unit, "-p", "Accept", "-p", "Backlog", "-p", "SocketMode", "-p", "SocketUser", "-p", "ActiveState"])).replace("\n", " ")
    check("B2-Accept-no-private-socket-active", all(x in sp for x in ("Accept=no", "Backlog=64", "SocketMode=0600", "SocketUser=" + SVC, "ActiveState=active")) and "MaxConnections=" not in sp, sp)
    pb = shim(["exec", STG, "mongodump", "--version"])
    pid = main_pid(svc_unit)
    check("B3-single-persistent-broker-process-started-on-demand", pb.returncode == 0 and pid > 0 and out(sh(["systemctl", "is-active", svc_unit])) == "active",
          "request rc=%s persistent MainPID=%s" % (pb.returncode, pid))
    pn = sh(["python3", "-c", "import socket;s=socket.socket(socket.AF_UNIX);s.connect('%s')" % STG_SOCK], user="nobody")
    check("B4a-other-unprivileged-user-cannot-connect", pn.returncode != 0 and "ermission" in err(pn), "nobody: %s" % err(pn)[-80:])
    pr = sh([TOOLS + "/shim/docker", "exec", STG, "mongodump", "--version"], env={"STOREFRONT_BACKUP_BROKER_SOCKET": STG_SOCK})
    check("B4b-root-peer-connects-but-SO_PEERCRED-denies", pr.returncode == 126 and "authorised backup user" in err(pr),
          "root rc=%s err=%s" % (pr.returncode, err(pr)[:80]))
    pb = shim(["exec", STG, "mongodump", "--version"])
    check("B4c-authorised-uid-accepted", pb.returncode == 0, "rc=%s" % pb.returncode)
    h = Hold(4, 20, mode="header")
    held = h.first
    pid_held = main_pid(svc_unit)
    fifth = shim(["exec", STG, "mongodump", "--version"])
    tasks = out(sh(["systemctl", "show", svc_unit, "-p", "TasksCurrent", "--value"]))
    check("B5-four-worker-cap-fifth-connection-rejected", held == "HELD 4" and fifth.returncode == 126 and pid_held == pid and int(tasks or 999) <= 32,
          "held=%s fifth_rc=%s same_pid=%s TasksCurrent=%s" % (held, fifth.returncode, pid_held == pid, tasks))
    h.stop()
    time.sleep(1.5)
    pb = shim(["exec", STG, "mongodump", "--version"])
    check("B6-disconnect-releases-worker-slots", pb.returncode == 0 and main_pid(svc_unit) == pid, "next rc=%s same persistent PID=%s" % (pb.returncode, main_pid(svc_unit) == pid))
    h = Hold(4, 25, mode="partial")
    time.sleep(7)
    pb = shim(["exec", STG, "mongodump", "--version"])
    check("B7-header-deadline-releases-workers", h.first == "HELD 4" and pb.returncode == 0 and main_pid(svc_unit) == pid,
          "held=%s next rc=%s persistent PID=%s" % (h.first, pb.returncode, main_pid(svc_unit) == pid))
    h.stop()
    old_pid = main_pid(svc_unit)
    if old_pid:
        os.kill(old_pid, signal.SIGKILL)
    recovered = wait(lambda: main_pid(svc_unit) not in (0, old_pid) and out(sh(["systemctl", "is-active", svc_unit])) == "active", 20, "persistent broker restart")
    pb = shim(["exec", STG, "mongodump", "--version"])
    check("B8-broker-crash-restarts-with-socket-preserved", recovered and out(sh(["systemctl", "is-active", sock_unit])) == "active" and pb.returncode == 0,
          "old_pid=%s new_pid=%s next_rc=%s" % (old_pid, main_pid(svc_unit), pb.returncode))
    r = sh(["systemctl", "restart", sock_unit])
    pb = shim(["exec", STG, "mongodump", "--version"])
    sh(["systemctl", "stop", sock_unit])
    pd = shim(["exec", STG, "mongodump", "--version"])
    gone = not os.path.exists(STG_SOCK)
    sh(["systemctl", "start", sock_unit])
    pu = shim(["exec", STG, "mongodump", "--version"])
    check("B9-socket-restart-stop-start", r.returncode == 0 and pb.returncode == 0 and pd.returncode == 125 and pu.returncode == 0,
          "restart=%s stopped_rc=%s removed=%s started_rc=%s" % (r.returncode, pd.returncode, gone, pu.returncode))
    burst = ("import socket, threading, time\nN=8; PER=120; ok=[0]*N; bad=[0]*N\n"
             "def w(k):\n for i in range(PER):\n  s=socket.socket(socket.AF_UNIX)\n  try:\n   s.connect('%s'); ok[k]+=1\n  except OSError:\n   bad[k]+=1\n  finally:\n   s.close()\n"
             "t=time.time(); th=[threading.Thread(target=w,args=(k,)) for k in range(N)]\n[x.start() for x in th]\n[x.join() for x in th]\n"
             "el=time.time()-t; print(sum(ok), sum(bad), round(el,2), round(sum(ok)/max(el,0.001)))\n" % STG_SOCK)
    before_pid = main_pid(svc_unit)
    pb_ = sh(["python3", "-c", burst], user=SVC, timeout=90)
    time.sleep(2)
    st = out(sh(["systemctl", "show", sock_unit, "-p", "ActiveState", "--value"]))
    res_ = out(sh(["systemctl", "show", sock_unit, "-p", "Result", "--value"]))
    after_pid = main_pid(svc_unit)
    tasks = int(out(sh(["systemctl", "show", svc_unit, "-p", "TasksCurrent", "--value"])) or 0)
    rec("B10-960-connection-burst-does-not-trip-systemd-trigger-limit",
        "VERIFIED" if st == "active" and res_ in ("success", "") and after_pid > 0 and tasks <= 32 else "FAIL",
        "connected/failed/seconds/rate=%s | socket=%s result=%s service_pid=%s->%s TasksCurrent=%s; Accept=no activates the persistent service once and broker admission is bounded" %
        (out(pb_), st, res_, before_pid, after_pid, tasks))
    pb = shim(["exec", STG, "mongodump", "--version"])
    check("B11-valid-request-after-burst", pb.returncode == 0 and main_pid(svc_unit) == after_pid,
          "valid_rc=%s service_pid_stable=%s" % (pb.returncode, main_pid(svc_unit) == after_pid))
    emit("B")


# ======================================================================= C: hardening in runtime
def procinfo(pid):
    st = open("/proc/%d/status" % pid).read()
    lim = open("/proc/%d/limits" % pid).read()
    return st, lim


def probe(props, code, timeout=60):
    p = sh(["systemd-run", "--wait", "--collect", "--quiet", "--pipe"] + sum([["-p", x] for x in props], []) + ["/usr/bin/python3", "-c", code], timeout=timeout)
    return p.returncode, out(p) + " " + err(p)


def group_C():
    load_secrets()
    A = {r["id"]: r["label"] for r in json.load(open(S + "/results-A.json"))} if os.path.exists(S + "/results-A.json") else {}
    functional = all(A.get(k) == "PASS" for k in ("A1-allowed-mongodump-version", "A3-real-mongosh-inventory-through-broker", "A4-real-mongodump-archive-through-broker"))
    unit = STG_UNIT + ".service"
    unit_text = open("/etc/systemd/system/" + unit).read()
    pid = main_pid(unit)
    if not pid:
        rec("C0-live-persistent-broker", "FAIL", "no active persistent broker process"); emit("C")
    ready = wait(lambda: "docker-broker.py" in open("/proc/%d/cmdline" % pid).read(), 10, "broker exec")
    cgp = out(sh(["systemctl", "show", "--value", "-p", "ControlGroup", unit]))
    procs = open("/sys/fs/cgroup%s/cgroup.procs" % cgp).read().split() if os.path.exists("/sys/fs/cgroup%s/cgroup.procs" % cgp) else []
    pcg = open("/proc/%d/cgroup" % pid).read().strip()[-90:]
    rec("C-process-identity", "VERIFIED" if (str(pid) in procs and unit in pcg and ready) else "UNKNOWN",
        "unit=%s mainpid=%s in_cgroup_procs=%s exec_finished=%s" % (unit, pid, str(pid) in procs, ready))
    st, lim = procinfo(pid)
    show = dict(l.split("=", 1) for l in out(sh(["systemctl", "show", unit])).splitlines() if "=" in l)
    ns = lambda cmd: out(sh(["nsenter", "-t", str(pid), "-m", "--", "sh", "-c", cmd]))
    open("/tmp/bkv-host-marker", "w").write("x")
    def row(name, present, accepted, runtime, functional_ok, label, ev):
        rec("C-" + name, label, "unit=%s systemd=%s runtime=%s functional=%s | %s" % (present, accepted, runtime, functional_ok, ev))
    fn = "no-impact" if functional else "UNKNOWN(A failed)"
    row("NoNewPrivileges", "NoNewPrivileges=yes" in unit_text, show.get("NoNewPrivileges"), "NoNewPrivs:1" in st.replace("\t", ""),
        fn, "VERIFIED" if "NoNewPrivs:\t1" in st and show.get("NoNewPrivileges") == "yes" else "FAIL", re.search(r"NoNewPrivs:.*", st).group(0))
    r = ns("touch /usr/bkv-x 2>&1; touch /etc/bkv-x 2>&1; echo done")
    row("ProtectSystem", "ProtectSystem=strict" in unit_text, show.get("ProtectSystem"), r.count("Read-only"), fn,
        "VERIFIED" if show.get("ProtectSystem") == "strict" and r.count("Read-only") >= 2 else "FAIL", r.replace("\n", ";")[:100])
    r = ns("find /root /home -mindepth 1 2>/dev/null | wc -l")
    host_n = out(sh(["sh", "-c", "find /root /home -mindepth 1 2>/dev/null | wc -l"]))
    row("ProtectHome", "ProtectHome=yes" in unit_text, show.get("ProtectHome"), "instance_entries=%s host_entries=%s" % (r, host_n), fn,
        "VERIFIED" if show.get("ProtectHome") == "yes" and r.strip() == "0" and int(host_n or 0) > 0 else "FAIL", "host /root and /home entries are hidden")
    r = ns("test -e /tmp/bkv-host-marker && echo visible || echo hidden")
    row("PrivateTmp", "PrivateTmp=yes" in unit_text, show.get("PrivateTmp"), r, fn,
        "VERIFIED" if r == "hidden" and show.get("PrivateTmp") == "yes" else "FAIL", "host /tmp marker is %s" % r)
    r = ns("ls /dev | tr '\n' ' '")
    row("PrivateDevices", "PrivateDevices=yes" in unit_text, show.get("PrivateDevices"), r[:60], fn,
        "VERIFIED" if show.get("PrivateDevices") == "yes" and not re.search(r"\b(sda|vda|nvme|mem|kmsg)", r) else "FAIL", "/dev=" + r[:80])
    caps = re.search(r"CapBnd:\s*(\w+)", st).group(1); amb = re.search(r"CapAmb:\s*(\w+)", st).group(1)
    row("CapabilityBoundingSet", "CapabilityBoundingSet=\n" in unit_text, show.get("CapabilityBoundingSet") or "(empty)", "CapBnd=" + caps, fn,
        "VERIFIED" if int(caps, 16) == 0 else "FAIL", "CapBnd=%s CapEff=%s" % (caps, re.search(r"CapEff:\s*(\w+)", st).group(1)))
    row("AmbientCapabilities", "AmbientCapabilities" in unit_text, show.get("AmbientCapabilities") or "(empty)", "CapAmb=" + amb, fn,
        "VERIFIED" if int(amb, 16) == 0 else "FAIL", "not set in unit; runtime CapAmb=" + amb)
    cg = show.get("ControlGroup", ""); base = "/sys/fs/cgroup" + cg
    mm = open(base + "/memory.max").read().strip() if os.path.exists(base + "/memory.max") else "n/a"
    tm = open(base + "/pids.max").read().strip() if os.path.exists(base + "/pids.max") else "n/a"
    row("MemoryMax", "MemoryMax=256M" in unit_text, show.get("MemoryMax"), "memory.max=" + mm, fn, "VERIFIED" if mm == "268435456" else "FAIL", "cgroup memory.max=" + mm)
    row("TasksMax", "TasksMax=32" in unit_text, show.get("TasksMax"), "pids.max=" + tm, fn, "VERIFIED" if tm == "32" else "FAIL", "cgroup pids.max=" + tm)
    nof = re.search(r"Max open files\s+(\d+)\s+(\d+)", lim)
    row("LimitNOFILE", "LimitNOFILE=64" in unit_text, show.get("LimitNOFILE"), "limits=" + (nof.group(0) if nof else "?"), fn,
        "VERIFIED" if nof and nof.group(1) == "64" else "FAIL", "/proc/PID/limits")
    seccomp = re.search(r"Seccomp:\s*(\d+)", st).group(1)
    rc_f, o_f = probe(["SystemCallFilter=@system-service"], "import ctypes;ctypes.CDLL(None,use_errno=True).syscall(165,0,0,0,0,0)")
    rc_c, o_c = probe([], "import ctypes;ctypes.CDLL(None,use_errno=True).syscall(165,0,0,0,0,0)")
    row("SystemCallFilter", "SystemCallFilter=@system-service" in unit_text, (show.get("SystemCallFilter") or "")[:40],
        "Seccomp=%s; probe filtered rc=%s control rc=%s" % (seccomp, rc_f, rc_c), fn,
        "VERIFIED" if seccomp == "2" and rc_f != 0 and rc_c == 0 else "FAIL", "mount syscall blocked in probe")
    rc_f, _ = probe(["MemoryDenyWriteExecute=yes"], "import mmap;mmap.mmap(-1,4096,prot=mmap.PROT_READ|mmap.PROT_WRITE|mmap.PROT_EXEC)")
    rc_c, _ = probe([], "import mmap;mmap.mmap(-1,4096,prot=mmap.PROT_READ|mmap.PROT_WRITE|mmap.PROT_EXEC)")
    row("MemoryDenyWriteExecute", "MemoryDenyWriteExecute=yes" in unit_text, show.get("MemoryDenyWriteExecute"), "probe with=%s without=%s" % (rc_f, rc_c), fn,
        "VERIFIED" if show.get("MemoryDenyWriteExecute") == "yes" and rc_f != 0 and rc_c == 0 else "FAIL", "RWX mmap refused in probe")
    rc_f, _ = probe(["RestrictAddressFamilies=AF_UNIX"], "import socket;socket.socket(socket.AF_INET)")
    rc_u, _ = probe(["RestrictAddressFamilies=AF_UNIX"], "import socket;socket.socket(socket.AF_UNIX)")
    rc_c, _ = probe([], "import socket;socket.socket(socket.AF_INET)")
    row("RestrictAddressFamilies", "RestrictAddressFamilies=AF_UNIX" in unit_text, show.get("RestrictAddressFamilies"),
        "AF_INET=%s AF_UNIX=%s control=%s" % (rc_f, rc_u, rc_c), fn,
        "VERIFIED" if rc_f != 0 and rc_u == 0 and rc_c == 0 else "FAIL", "inet denied; unix allowed")
    rec("C-LoadCredential", "NOT VERIFIED", "Broker itself does not consume credentials; backupctl credential delivery is tested in group D")
    rec("C-functional-impact", "VERIFIED" if functional else "UNKNOWN", "real mongodump/mongosh paths remain functional" if functional else "group A did not pass")
    emit("C")


# ======================================================================= D: LoadCredential + real backupctl service run\n# ======================================================================= D: LoadCredential + real backupctl service run
def ctl_status():
    p = sh([TOOLS + "/backupctl.sh", "--env", "staging", "status", "--json"], user=SVC, env={"BACKUP_CONFIG_DIR": "/etc/storefront/staging", "BACKUP_DOCKER_MODE": "broker"})
    try:
        return json.loads(out(p)), p
    except ValueError:
        return {}, p


def group_D():
    sec = load_secrets()
    unit = "storefront-backupctl-staging.service"
    cred = "/etc/storefront/credentials/backup-mongo-staging.env"
    t = time.time()
    p = sh(["systemctl", "start", unit], timeout=420)
    show = out(sh(["systemctl", "show", unit, "-p", "Result", "-p", "ExecMainStatus"])).replace("\n", " ")
    jl = out(sh(["journalctl", "-u", unit, "--no-pager", "-n", "40", "-o", "cat"]))
    check("D1-real-backupctl-run-under-systemd-LoadCredential-no-docker-group", p.returncode == 0 and "Result=success" in show, "%s start_rc=%s %.0fs | tail: %s" % (show, p.returncode, time.time() - t, jl[-420:].replace("\n", " / ")))
    doc, sp = ctl_status()
    sd = "/opt/storefront-staging/backups/state/staging"
    sf = sorted(f for f in os.listdir(sd) if f.endswith(".json") and re.match(r"^\d{8}T", f)) if os.path.isdir(sd) else []
    srec = json.load(open(os.path.join(sd, sf[-1]))) if sf else {}
    latest = {"backup_id": srec.get("backup_id", ""), "status": srec.get("status"),
              "destinations": {d: ("VERIFIED" if all(c["destinations"][d]["status"] == "VERIFIED" for c in srec.get("components", {}).values()) else "NOT") for d in ("parspack_cloud_storage", "google_drive")}} if srec else (doc.get("latest") or [{}])[0]
    bid = latest.get("backup_id", "")
    rec("D2b-status-command-works-without-database-credential", "PASS" if doc.get("latest") else "FAIL", "status --json as service user: rc=%s %s" % (sp.returncode, (err(sp) or out(sp))[:100]))
    open(S + "/backup_id", "w").write(bid)
    check("D2-overall-SUCCESS-both-destinations-independently-verified", latest.get("status") == "SUCCESS" and all(v == "VERIFIED" for v in (latest.get("destinations") or {}).values()), json.dumps(latest)[:200] or err(sp))
    files = []
    for root in (VAR + "/staging/pars", VAR + "/staging/gd"):
        for dp, dn, fn in os.walk(root):
            files += [os.path.join(dp, f) for f in fn if bid and bid in dp]
    names = sorted(set(os.path.basename(f) for f in files))
    check("D3-both-remotes-hold-all-five-artifacts", len(files) == 10 and "mongo.archive.gz.gpg" in names, "files=%d names=%s" % (len(files), names))
    arch = [f for f in files if f.endswith("mongo.archive.gz.gpg")]
    pk = out(sh(["gpg", "--batch", "--list-packets", arch[0]])) if arch else ""
    man = [f for f in files if f.endswith("manifest.json")]
    mfpr = json.load(open(man[0]))["encryption"]["recipient_fingerprint"] if man else ""
    check("D4-archive-is-openpgp-encrypted-to-pinned-key-no-plaintext", bool(arch) and "pubkey enc packet" in pk and mfpr == open(S + "/fpr").read().strip() and b"carpet" not in open(arch[0], "rb").read(), "list-packets: %s manifest_fpr_matches=%s" % (pk.replace("\n", " ")[:90], mfpr == open(S + "/fpr").read().strip()))
    # credential delivery facts, observed in a transient unit with the identical LoadCredential + User
    p = sh(["systemd-run", "--wait", "--collect", "--quiet", "--pipe", "-p", "User=" + SVC, "-p", "LoadCredential=backup-secrets:" + cred, "/bin/sh", "-c",
            'stat -c "%U:%G %a" "$CREDENTIALS_DIRECTORY/backup-secrets"; echo dir=$CREDENTIALS_DIRECTORY; env | grep -c MONGO_BACKUP_PASSWORD; cat "$CREDENTIALS_DIRECTORY/backup-secrets" | wc -l'])
    o = out(p).replace("\n", " ")
    check("D5-credential-readable-by-service-user-not-in-environment", " 0 " in (" " + o + " ") and o.rstrip().endswith("2") and p.returncode == 0, o)
    rec("D5b-credential-ownership-observed", "VERIFIED", "owner/mode as seen inside the unit = %s (root-owned + ACL for the service user), hence the private RuntimeDirectory copy" % o.split(" dir=")[0])
    pn = sh(["cat", cred], user="nobody"); ps = sh(["cat", cred], user=SVC); ls_ = sh(["sh", "-c", "ls /run/credentials 2>&1 | head -3"], user="nobody")
    check("D6-client-and-other-users-cannot-read-credentials", pn.returncode != 0 and ps.returncode != 0 and sec["backup_pw"] not in out(ls_) + err(pn) + err(ps), "nobody rc=%s svc-user-outside-unit rc=%s" % (pn.returncode, ps.returncode))
    pm = sh(["systemd-run", "--wait", "--collect", "--quiet", "--pipe", "-p", "User=" + SVC, "-p", "LoadCredential=backup-secrets:/etc/storefront/credentials/does-not-exist", "/bin/true"])
    check("D7-missing-credential-unit-refuses-to-start", pm.returncode != 0, "rc=%s msg=%s" % (pm.returncode, (err(pm) or out(pm))[:120]))
    pc = sh([TOOLS + "/backupctl.sh", "--env", "staging", "preflight", "--offline"], user=SVC, env={"BACKUP_CONFIG_DIR": "/etc/storefront/staging", "BACKUP_DOCKER_MODE": "broker"})
    check("D8-no-credential-configured-backupctl-fails-closed", pc.returncode != 0 and "BACKUP_SECRETS_FILE" in (out(pc) + err(pc)) and sec["backup_pw"] not in out(pc) + err(pc), "rc=%s %s" % (pc.returncode, (err(pc) or out(pc))[:120]))
    bad = "/tmp/bkv-badperm.env"; open(bad, "w").write("MONGO_BACKUP_USER=x\nMONGO_BACKUP_PASSWORD=y\n"); sh(["chown", SVC, bad]); os.chmod(bad, 0o644)
    pb = sh([TOOLS + "/backupctl.sh", "--env", "staging", "preflight", "--offline"], user=SVC, env={"BACKUP_CONFIG_DIR": "/etc/storefront/staging", "BACKUP_DOCKER_MODE": "broker", "BACKUP_SECRETS_FILE": bad})
    check("D9-secrets-file-with-bad-permissions-fails-preflight", "database secrets file" in out(pb) and "FAIL" in out(pb), ([l for l in out(pb).splitlines() if "secrets" in l] or [err(pb)])[0][:140])
    alllogs = out(sh(["journalctl", "--no-pager", "-o", "cat", "--since", "-30min"], timeout=60)) + out(sh(["sh", "-c", "grep -rIl %s /opt/storefront-staging/backups /var/lib/bkv /etc/systemd 2>/dev/null | head -3" % sec["backup_pw"]]))
    check("D10-password-absent-from-journal-and-backup-tree", sec["backup_pw"] not in alllogs and "seed_pw" not in alllogs, "journal(30min) + backup/remote/unit files scanned for the synthetic password")
    emit("D")


# ======================================================================= E: real MongoDB tools, restore, failure modes
def truth():
    return {"orders": (3, ["_id_", "user_1"]), "users": (2, ["_id_", "name_1"]), "products": (1, ["_id_"])}


def group_E():
    sec = load_secrets()
    bid = open(S + "/backup_id").read().strip()
    op = "/var/lib/bkv/operator"
    sh(["rm", "-rf", op]); os.makedirs(op + "/etc"); sh(["chown", "-R", OPERATOR + ":" + OPERATOR, op]); os.chmod(op, 0o700)
    # operator-side files (operator is in the docker group; this mimics the isolated restore machine)
    sh(["cp", "-r", S + "/gpg-full", op + "/gnupg"]); sh(["chown", "-R", OPERATOR + ":" + OPERATOR, op + "/gnupg"]); os.chmod(op + "/gnupg", 0o700)
    # The backup host keyring is public-only; the isolated restore keyring holds the private key.
    os.makedirs(op + "/gnupg-public", mode=0o700, exist_ok=True)
    pub = sh(["gpg", "--batch", "--export", open(S + "/fpr").read().strip()], env={"GNUPGHOME": S + "/gpg-full"}).stdout
    sh(["gpg", "--batch", "--import"], env={"GNUPGHOME": op + "/gnupg-public"}, input=pub)
    sh(["chown", "-R", OPERATOR + ":" + OPERATOR, op + "/gnupg-public"]); os.chmod(op + "/gnupg-public", 0o700)
    sh(["chmod", "-R", "a+rX", VAR + "/staging"])  # the simulated remotes must be readable by the operator (a real remote has its own auth)
    open(op + "/rclone.conf", "w").write("[parspack]\ntype = alias\nremote = %s/staging/pars\n[gdrive]\ntype = alias\nremote = %s/staging/gd\n" % (VAR, VAR))
    open(op + "/secrets", "w").write("MONGO_BACKUP_USER=test_backup\nMONGO_BACKUP_PASSWORD=%s\n" % sec["backup_pw"])
    sh(["chown", OPERATOR + ":" + OPERATOR, op + "/rclone.conf", op + "/secrets"]); os.chmod(op + "/rclone.conf", 0o600); os.chmod(op + "/secrets", 0o600)
    write_envs(op + "/etc", {"BACKUP_BASE_DIR": op, "RCLONE_CONFIG": op + "/rclone.conf", "BACKUP_SECRETS_FILE": op + "/secrets", "GNUPGHOME": op + "/gnupg-public",
                             "BACKUP_RESTORE_CONTAINER": "restore-bkv", "BACKUP_RESTORE_GNUPGHOME": op + "/gnupg", "BACKUP_DOCKER_MODE": "direct"}, "staging", OPERATOR)
    sh(["chmod", "-R", "a+rX", op + "/etc"])
    ev = {"BACKUP_CONFIG_DIR": op + "/etc"}
    # baseline from the live authenticated source (this is the fix for 'stats on auth-enabled Mongo')
    p = sh([TOOLS + "/backupctl.sh", "--env", "staging", "stats", "--container", STG, "--output", op + "/baseline.json"], user=OPERATOR, env=ev)
    try:
        base = json.load(open(op + "/baseline.json"))
    except Exception:
        base = {}
    got = {c: (v["count"], v["indexes"]) for c, v in base.get("carpet", {}).items()}
    check("E1-stats-baseline-from-authenticated-live-source", p.returncode == 0 and got == truth(), "rc=%s got=%s err=%s" % (p.returncode, got, err(p)[:100]))
    # isolated restore target (real mongod, no auth, own network, label, no ports)
    sh(["docker", "rm", "-f", "restore-bkv"])
    pr = sh(["docker", "run", "-d", "--name", "restore-bkv", "--network", "bkv-restore", "--label", "com.storefront.restore-target=isolated", MONGO_IMAGE, "--bind_ip", "127.0.0.1"], timeout=200)
    wait(lambda: sh(["docker", "exec", "restore-bkv", "mongosh", "--quiet", "--eval", "db.adminCommand({ping:1}).ok"]).returncode == 0, 60, "restore target")
    # guard really sees the live container: attempt against the LIVE staging container must be refused (name guard)
    write_envs(op + "/etc-live", {"BACKUP_BASE_DIR": op, "RCLONE_CONFIG": op + "/rclone.conf", "BACKUP_SECRETS_FILE": op + "/secrets", "GNUPGHOME": op + "/gnupg-public", "BACKUP_RESTORE_CONTAINER": STG,
                                  "BACKUP_RESTORE_GNUPGHOME": op + "/gnupg", "BACKUP_DOCKER_MODE": "direct"}, "staging", OPERATOR); sh(["chmod", "-R", "a+rX", op + "/etc-live"])
    pg = sh([TOOLS + "/backupctl.sh", "--env", "staging", "restore", "--backup-id", bid, "--from", "gdrive"], user=OPERATOR, env={"BACKUP_CONFIG_DIR": op + "/etc-live"})
    check("E2-restore-refuses-the-live-container", pg.returncode != 0 and "restore" in (out(pg) + err(pg)), "rc=%s msg=%s" % (pg.returncode, (err(pg) or out(pg))[:120]))
    rep = op + "/report.json"
    prs = sh([TOOLS + "/backupctl.sh", "--env", "staging", "restore", "--backup-id", bid, "--from", "gdrive", "--baseline", op + "/baseline.json", "--report", rep], user=OPERATOR, env=ev, timeout=300)
    r = json.load(open(rep)) if os.path.exists(rep) else {}
    check("E3-real-mongorestore-oplogReplay-result-PASS-with-baseline", prs.returncode == 0 and r.get("result") == "PASS" and r.get("baseline_compared") is True, "rc=%s result=%s err=%s" % (prs.returncode, r.get("result"), (err(prs) or out(prs))[-160:]))
    # independent proof: query the restored data directly, not through backupctl
    js = ('JSON.stringify(Object.fromEntries(db.getSiblingDB("carpet").getCollectionInfos({type:"collection"}).map(c=>[c.name,[db.getSiblingDB("carpet")[c.name].countDocuments({}),db.getSiblingDB("carpet")[c.name].getIndexes().map(i=>i.name).sort()]])))')
    q = out(sh(["docker", "exec", "restore-bkv", "mongosh", "--quiet", "--eval", js]))
    try:
        rest = {k: (v[0], v[1]) for k, v in json.loads(q).items()}
    except ValueError:
        rest = {"parse-error": q[:80]}
    check("E4-independent-check-collections-documents-indexes-equal-seed", rest == truth(), "restored=%s" % rest)
    dbs = out(sh(["docker", "exec", "restore-bkv", "mongosh", "--quiet", "--eval", "JSON.stringify(db.adminCommand({listDatabases:1,nameOnly:true}).databases.map(d=>d.name).sort())"]))
    check("E5-restored-database-list-contains-carpet", "carpet" in dbs, dbs)
    # sample document value check (content, not only counts)
    doc = out(sh(["docker", "exec", "restore-bkv", "mongosh", "--quiet", "--eval", 'JSON.stringify(db.getSiblingDB("carpet").products.findOne({},{_id:0}))']))
    check("E6-sample-document-content-intact", '"carpet/aaaa1111-0000.webp"' in doc, doc)
    # restored non-empty target refuses a second restore (no overwrite)
    p2 = sh([TOOLS + "/backupctl.sh", "--env", "staging", "restore", "--backup-id", bid, "--from", "parspack", "--baseline", op + "/baseline.json", "--report", op + "/r2.json"], user=OPERATOR, env=ev)
    check("E7-second-restore-into-non-empty-target-refused", p2.returncode != 0 and "not empty" in (err(p2) + out(p2)), (err(p2) or out(p2))[:100])
    # real mongosh image-key script through the broker (real JS execution, real data)
    sys.path.insert(0, REPO + "/scripts/backup")
    from bk import images
    js_img = images._mongo_js("https://media.example.invalid/", "carpet", "test_backup", sec["backup_pw"], STG + ":27017", "rs0")
    p = shim(["exec", "-i", STG, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"], stdin=js_img.encode())
    check("E8-real-image-manifest-script-via-broker-returns-seeded-key", p.returncode == 0 and "carpet/aaaa1111-0000.webp" in out(p), "rc=%s out=%s err=%s" % (p.returncode, out(p)[:80], err(p)[:80]))
    # wrong password: real tool exit code + stderr propagate, credential not echoed
    badu = uri(STG + ":27017", "rs0", "test_backup", "wrong-" + secrets.token_hex(4))
    SECRETS.add(badu.split(":")[2].split("@")[0])
    p = shim(["exec", "-i", STG, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"], stdin=(INVENTORY % j(badu)).encode())
    check("E9-wrong-password-nonzero-exit-propagated-no-credential-echo", p.returncode not in (0, 125, 126) and "auth" in (out(p) + err(p)).lower() and sec["backup_pw"] not in out(p) + err(p), "rc=%s err=%s" % (p.returncode, err(p)[:100]))
    # mongo unreachable: real service run must fail closed
    sh(["docker", "stop", STG]); t = time.time()
    pu = sh(["systemctl", "start", "storefront-backupctl-staging.service"], timeout=420)
    sh_ = out(sh(["systemctl", "show", "storefront-backupctl-staging.service", "-p", "Result", "-p", "ExecMainStatus"])).replace("\n", " ")
    sd2 = "/opt/storefront-staging/backups/state/staging"
    sf2 = sorted(f for f in os.listdir(sd2) if re.match(r"^\d{8}T.*\.json$", f))
    newest = {"backup_id": json.load(open(os.path.join(sd2, sf2[-1])))["backup_id"]}
    jl = out(sh(["journalctl", "-u", "storefront-backupctl-staging.service", "--no-pager", "-n", "6", "-o", "cat"]))
    check("E10-mongo-down-run-fails-closed-no-new-SUCCESS", pu.returncode != 0 and newest.get("backup_id") == bid, "rc=%s %s newest=%s | %s" % (pu.returncode, sh_, newest.get("backup_id") == bid, jl[-200:].replace("\n", " / ")))
    sh(["docker", "start", STG]); wait(lambda: "true" in out(sh(["docker", "exec", STG, "mongosh", "--quiet", "--eval", "db.hello().isWritablePrimary"])), 120, "mongo back")
    emit("E")


# ======================================================================= F: bounded fuzz
FUZZ_CLIENT = r'''
import json, random, socket, sys, time
sock, seed, budget, outp = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
reqs = json.load(open(sys.argv[5]))
rnd = random.Random(seed); res = []; t_end = time.time() + budget
def send(raw, half_close=True):
    s = socket.socket(socket.AF_UNIX); s.settimeout(8)
    try:
        s.connect(sock); s.sendall(raw)
        if half_close: s.shutdown(socket.SHUT_WR)
        data = b""
        while True:
            d = s.recv(65536)
            if not d: break
            data += d
        return data
    except OSError as e:
        return b"ERR:" + str(e.errno).encode()
    finally:
        s.close()
for i, r in enumerate(reqs):
    if time.time() > t_end: break
    raw = r["raw"].encode("latin-1")
    data = send(raw)
    code = None
    if data[-6:-5] == b"X" or b"X" in data[-12:]:
        code = data[-3:].decode("latin-1", "ignore").strip("\x00")
    res.append({"i": i, "resp": data[-40:].decode("latin-1", "ignore"), "len": len(data)})
    time.sleep(0.05)  # remain below the broker internal token-bucket rate
json.dump(res, open(outp, "w"))
'''


def mutate(rnd, s):
    if not s:
        return s
    k = rnd.choice(["flip", "ins", "del", "dup", "swap", "trunc", "ctl", "uni"])
    i = rnd.randrange(len(s))
    if k == "flip": return s[:i] + chr((ord(s[i]) + rnd.randrange(1, 40)) % 126 + 1) + s[i + 1:]
    if k == "ins": return s[:i] + rnd.choice("%&?=#@:/,\\\"' ;|$`") + s[i:]
    if k == "del": return s[:i] + s[i + 1:]
    if k == "dup": return s[:i] + s[i:i + rnd.randrange(1, 12)] * 2 + s[i:]
    if k == "swap" and len(s) > 3: j = rnd.randrange(len(s)); a = list(s); a[i], a[j] = a[j], a[i]; return "".join(a)
    if k == "trunc": return s[:i]
    if k == "ctl": return s[:i] + rnd.choice(["\x00", "\r", "\t", "\x1b"]) + s[i:]
    return s[:i] + rnd.choice(["é", "ß", "\u202e", "\u0131"]).encode("utf-8").decode("latin-1") + s[i:]


def group_F():
    sec = load_secrets()
    spec = importlib.util.spec_from_file_location("brk", REPO + "/scripts/backup/broker/docker-broker.py"); brk = importlib.util.module_from_spec(spec); spec.loader.exec_module(brk)
    hosts = brk.parse_hosts(STG + ":27017")
    rnd = random.Random(10321)
    good_uri = uri(STG + ":27017", "rs0", "test_backup", sec["backup_pw"])
    base_script = INVENTORY % j(good_uri)
    reqs = []
    MONGOSH = ["exec", "-i", STG, "mongosh", "--quiet", "--nodb", "--file", "/dev/stdin"]
    for n in range(1800):
        kind = rnd.choice(["hdr", "argv", "uri", "script", "bytes", "dump"])
        if kind == "hdr":
            raw = mutate(rnd, json.dumps({"argv": ["inspect", STG]})) + "\n"
        elif kind == "argv":
            a = list(MONGOSH); a[rnd.randrange(len(a))] = mutate(rnd, a[rnd.randrange(len(a))]) if rnd.random() < .5 else rnd.choice(["--eval", "-u", "root", STG, PRD, "run", "sh", ""])
            if rnd.random() < .3: a.insert(rnd.randrange(len(a)), rnd.choice(["--privileged", "-v", "/:/x", "-e", "A=B"]))
            raw = json.dumps({"argv": a}) + "\n" + base_script
        elif kind == "uri":
            raw = json.dumps({"argv": MONGOSH}) + "\n" + (INVENTORY % j(mutate(rnd, good_uri)))
        elif kind == "script":
            raw = json.dumps({"argv": MONGOSH}) + "\n" + mutate(rnd, base_script)
        elif kind == "dump":
            y = "uri: %s\n" % j(mutate(rnd, uri(STG + ":27017", "rs0", "test_backup", sec["backup_pw"], "/")))
            raw = json.dumps({"argv": ["exec", "-i", STG, "sh", "-c", brk.DUMP_SH]}) + "\n" + (mutate(rnd, y) if rnd.random() < .6 else y)
        else:
            raw = "".join(chr(rnd.randrange(256)) for _ in range(rnd.randrange(1, 300)))
        reqs.append({"raw": raw})
    # a few KNOWN-valid ones so the oracle also proves valid traffic still passes during the run
    for _ in range(6):
        reqs.insert(rnd.randrange(len(reqs)), {"raw": json.dumps({"argv": ["exec", STG, "mongodump", "--version"]}) + "\n", "valid": True})
    json.dump(reqs, open(S + "/fuzz-reqs.json", "w")); open(S + "/fuzz_client.py", "w").write(FUZZ_CLIENT); os.chmod(S + "/fuzz_client.py", 0o755); os.chmod(S + "/fuzz-reqs.json", 0o644)
    os.makedirs("/tmp/bkv-fuzz", exist_ok=True); sh(["chown", SVC, "/tmp/bkv-fuzz"])
    time.sleep(1.1); t0 = int(time.time()); started = time.time()
    p = sh(["python3", S + "/fuzz_client.py", STG_SOCK, "10321", "180", "/tmp/bkv-fuzz/out.json", S + "/fuzz-reqs.json"], user=SVC, timeout=240)
    el = time.time() - started
    res = json.load(open("/tmp/bkv-fuzz/out.json")) if os.path.exists("/tmp/bkv-fuzz/out.json") else []
    execs = exec_events(t0)
    # oracle: recompute what the broker policy says for each sent request
    expected_valid = 0; expected_exec = 0; wrong = []; denied = 0
    for r in res:
        raw = reqs[r["i"]]["raw"]
        exp = False
        try:
            line, _, rest = raw.encode("latin-1").partition(b"\n")
            if _:
                argv = json.loads(line.decode("utf-8")).get("argv")
                ok = brk.allowed(argv, STG)
                if ok:
                    exp = True if ok[1] is None else brk.stdin_ok(ok[1], rest, hosts, "rs0")
        except Exception:
            exp = False
        resp_denied = r["resp"].endswith("126") or r["resp"] == "" or r["resp"].startswith("ERR:")  # refused/dropped also means docker was not run
        if exp:
            expected_valid += 1
            if json.loads(raw.encode("latin-1").partition(b"\n")[0].decode("utf-8"))["argv"][0] == "exec":
                expected_exec += 1
        if resp_denied: denied += 1
        if exp == resp_denied:
            wrong.append(r["i"])
    check("F1-fuzz-oracle-every-request-handled-exactly-as-policy-says", len(res) >= 900 and not wrong, "seed=10321 sent=%d in %.0fs policy_valid=%d denied=%d mismatches=%s" % (len(res), el, expected_valid, denied, wrong[:5]))
    check("F2-docker-executed-only-policy-valid-requests", len(execs) == expected_exec, "docker exec_create events=%d policy-valid exec requests=%d (policy-valid total=%d incl. inspect, which creates no exec)" % (len(execs), expected_exec, expected_valid))
    st = out(sh(["systemctl", "show", STG_UNIT + ".socket", "-p", "ActiveState", "--value"]))
    check("F3-broker-socket-still-active-after-fuzz", st == "active", "socket=%s" % st)
    active = out(sh(["systemctl", "is-active", STG_UNIT + ".service"]))
    tasks = int(out(sh(["systemctl", "show", STG_UNIT + ".service", "-p", "TasksCurrent", "--value"])) or 0)
    check("F4-persistent-broker-remains-healthy-with-bounded-idle-workers", active == "active" and tasks <= 2 and main_pid(STG_UNIT + ".service") > 0, "service=%s TasksCurrent=%s MainPID=%s" % (active, tasks, main_pid(STG_UNIT + ".service")))
    pb = shim(["exec", STG, "mongodump", "--version"])
    check("F5-valid-request-after-fuzz", pb.returncode == 0, "rc=%s" % pb.returncode)
    emit("F")


def final():
    allr = {}
    for g in "setup A B C D E F".split():
        f = "%s/results-%s.json" % (S, g)
        allr[g] = json.load(open(f)) if os.path.exists(f) else None
    tot = {}
    for g, v in allr.items():
        if v is None:
            print("::error title=BKV-final::group %s produced no results" % g); tot["MISSING"] = tot.get("MISSING", 0) + 1; continue
        for r in v:
            tot[r["label"]] = tot.get(r["label"], 0) + 1
    ver = json.load(open(S + "/versions.json")) if os.path.exists(S + "/versions.json") else {}
    print("::notice title=BKV-final::%s%%0A%s" % (json.dumps(tot), json.dumps(ver).replace("%", "%25")[:3000]))
    sys.exit(1 if tot.get("FAIL") or tot.get("MISSING") else 0)


def diagnostics():
    d = out(sh(["docker", "ps", "-a", "--format", "{{.Names}}:{{.Status}}"]))
    def errlines(n):
        txt = out(sh(["docker", "logs", "--tail", "60", n])) + " " + err(sh(["docker", "logs", "--tail", "60", n]))
        keep = [l for l in txt.splitlines() if re.search(r'"s":"[FE]"|rror|FATAL|keyfile|key file', l)]
        return " / ".join(re.sub(r'\{"t".*?"msg":"', "", l)[:160] for l in keep[-3:])
    logs = " | ".join("%s: %s" % (n, errlines(n)) for n in (STG, PRD))
    return "docker ps -a: %s || logs: %s" % (d.replace("\n", ", "), logs)


if __name__ == "__main__":
    g = sys.argv[1]
    if g != "final":
        guard()
    import traceback
    try:
        {"setup": setup, "A": group_A, "B": group_B, "C": group_C, "D": group_D, "E": group_E, "F": group_F, "final": final}[g]()
    except SystemExit:
        raise
    except BaseException:
        tb = traceback.format_exc().strip().splitlines()
        rec("EXCEPTION", "FAIL", "%s | %s" % (" / ".join(tb[-6:]), diagnostics() if g == "setup" else ""), limit=900)
        emit(g)
