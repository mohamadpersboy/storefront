import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SCRIPTS = path.join(ROOT, "scripts/vps");
const SECRET = "s".repeat(40);

type Hit = { url: string; auth?: string };
let server: http.Server;
let base = "";
let hits: Hit[] = [];
let mode: { health: number; cron: number; warmup: number; warmupBody?: unknown } = { health: 200, cron: 200, warmup: 200 };

beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits.push({ url: req.url ?? "", auth: req.headers.authorization });
    if (req.url === "/api/health") return void res.writeHead(mode.health).end("{}");
    if (req.url?.startsWith("/api/v1/cron/")) {
      return void res.writeHead(req.headers.authorization === `Bearer ${SECRET}` ? mode.cron : 401).end("{}");
    }
    if (req.url === "/api/internal/warmup" && req.method === "POST") {
      const code = req.headers.authorization === `Bearer ${SECRET}` ? mode.warmup : 401;
      const body = code === 200 ? JSON.stringify(mode.warmupBody ?? { ok: true, warmed: [{ path: "/", bytes: 1234 }] }) : "{}";
      return void res.writeHead(code).end(body);
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

function runNode(script: string, args: string[], env: Record<string, string>) {
  return new Promise<{ code: number | null; out: string }>((resolve) => {
    const child = spawn(process.execPath, [path.join(SCRIPTS, script), ...args], { env: { NODE_ENV: "test", PATH: process.env.PATH ?? "", ...env } });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}

describe("run-cron.mjs", () => {
  const env = () => ({ CRON_SECRET: SECRET, CRON_BASE_URL: base });
  it("checks health, then calls the cron route with the Bearer secret", async () => {
    hits = []; mode = { health: 200, cron: 200, warmup: 200 };
    const r = await runNode("run-cron.mjs", ["notifications"], env());
    expect(r.code).toBe(0);
    expect(hits.map((h) => h.url)).toEqual(["/api/health", "/api/v1/cron/notifications"]);
    expect(hits[1].auth).toBe(`Bearer ${SECRET}`);
    expect(r.out).not.toContain(SECRET);
  });
  it("maps topup-reconcile to its own route", async () => {
    hits = [];
    expect((await runNode("run-cron.mjs", ["topup-reconcile"], env())).code).toBe(0);
    expect(hits[1].url).toBe("/api/v1/cron/topup-reconcile");
  });
  it("fails (1) and does not call the job when health is bad", async () => {
    hits = []; mode = { health: 503, cron: 200, warmup: 200 };
    const r = await runNode("run-cron.mjs", ["notifications"], env());
    expect(r.code).toBe(1);
    expect(hits.map((h) => h.url)).toEqual(["/api/health"]);
    mode = { health: 200, cron: 200, warmup: 200 };
  });
  it("fails (1) when the job answers non-2xx, and with a wrong secret", async () => {
    mode = { health: 200, cron: 500, warmup: 200 };
    expect((await runNode("run-cron.mjs", ["notifications"], env())).code).toBe(1);
    mode = { health: 200, cron: 200, warmup: 200 };
    const wrong = await runNode("run-cron.mjs", ["notifications"], { ...env(), CRON_SECRET: "x".repeat(40) });
    expect(wrong.code).toBe(1);
    expect(wrong.out).not.toContain("x".repeat(40));
  });
  it("exits 2 for an unknown job, a missing/short secret, or a non-loopback base URL", async () => {
    expect((await runNode("run-cron.mjs", ["rm-rf"], env())).code).toBe(2);
    expect((await runNode("run-cron.mjs", ["notifications"], { CRON_BASE_URL: base })).code).toBe(2);
    expect((await runNode("run-cron.mjs", ["notifications"], { ...env(), CRON_SECRET: "short" })).code).toBe(2);
    expect((await runNode("run-cron.mjs", ["notifications"], { ...env(), CRON_BASE_URL: "http://evil.test" })).code).toBe(2);
  });
});

describe("warmup.mjs", () => {
  const env = () => ({ WARMUP_SECRET: SECRET, WARMUP_BASE_URL: base });
  it("POSTs with the Bearer secret and succeeds on 200", async () => {
    hits = []; mode = { health: 200, cron: 200, warmup: 200 };
    const r = await runNode("warmup.mjs", [], env());
    expect(r.code).toBe(0);
    expect(hits[0]).toEqual({ url: "/api/internal/warmup", auth: `Bearer ${SECRET}` });
  });
  it("fails when a 200 answer does not say ok:true", async () => {
    mode = { health: 200, cron: 200, warmup: 200, warmupBody: {} };
    expect((await runNode("warmup.mjs", [], env())).code).toBe(1);
    mode = { health: 200, cron: 200, warmup: 200 };
  });
  it("fails on 503 or 401 and never prints the secret", async () => {
    mode = { health: 200, cron: 200, warmup: 503 };
    expect((await runNode("warmup.mjs", [], env())).code).not.toBe(0);
    mode = { health: 200, cron: 200, warmup: 200 };
    const wrong = await runNode("warmup.mjs", [], { ...env(), WARMUP_SECRET: "y".repeat(40) });
    expect(wrong.code).not.toBe(0);
    expect(wrong.out).not.toContain("y".repeat(40));
  });
});

// ---- shell wrappers, with a fake `docker` ----
function makeSandbox(dockerBody: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cron-sh-"));
  fs.mkdirSync(path.join(dir, "bin"));
  fs.writeFileSync(path.join(dir, "bin/docker"), `#!/usr/bin/env bash\n${dockerBody}\n`, { mode: 0o755 });
  return dir;
}
function runShell(script: string, args: string[], dir: string, extra: Record<string, string> = {}) {
  return spawnSync("bash", [path.join(SCRIPTS, script), ...args], {
    encoding: "utf8",
    env: {
      NODE_ENV: "test",
      PATH: `${dir}/bin:${process.env.PATH}`,
      STOREFRONT_CRON_LOCK: path.join(dir, "lock"),
      STOREFRONT_STATE_DIR: path.join(dir, "state"),
      STOREFRONT_ALERT_HOOK: path.join(dir, "hook.sh"),
      ...extra,
    },
  });
}
const status = (dir: string, job: string) => fs.readFileSync(path.join(dir, `state/cron/${job}.status`), "utf8").trim();

describe("cron-run.sh", () => {
  it("runs the job inside the container via stdin and records ok + last-success", () => {
    const dir = makeSandbox('echo "$@" > "$(dirname "$0")/../args"; cat > "$(dirname "$0")/../stdin"; exit 0');
    const r = runShell("cron-run.sh", ["notifications"], dir);
    expect(r.status).toBe(0);
    expect(fs.readFileSync(path.join(dir, "args"), "utf8").trim()).toBe("exec -i storefront-app node - notifications");
    expect(fs.readFileSync(path.join(dir, "stdin"), "utf8")).toContain("CRON_SECRET");
    expect(status(dir, "notifications")).toMatch(/^ok \d{4}-\d\d-\d\dT.*Z notifications$/);
    expect(fs.existsSync(path.join(dir, "state/cron/notifications.last-success"))).toBe(true);
  });
  it("records fail and exits non-zero when the job fails (so systemd runs OnFailure)", () => {
    const dir = makeSandbox("cat >/dev/null; exit 1");
    const r = runShell("cron-run.sh", ["topup-reconcile"], dir);
    expect(r.status).toBe(1);
    expect(status(dir, "topup-reconcile")).toMatch(/^fail /);
    expect(fs.existsSync(path.join(dir, "state/cron/topup-reconcile.last-success"))).toBe(false);
  });
  it("fails when the container is not running", () => {
    const dir = makeSandbox('cat >/dev/null; echo "Error: No such container" >&2; exit 1');
    expect(runShell("cron-run.sh", ["notifications"], dir).status).toBe(1);
  });
  it("skips (exit 0, status skipped) when another job holds the lock, and never calls docker", () => {
    const dir = makeSandbox('touch "$(dirname "$0")/../docker-called"; exit 0');
    const holder = spawn("bash", ["-c", `exec 8>"${dir}/lock"; flock -n 8; sleep 5`]);
    try {
      const deadline = Date.now() + 2000;
      while (!fs.existsSync(path.join(dir, "lock")) && Date.now() < deadline) { /* wait for the holder */ }
      spawnSync("sleep", ["0.3"]);
      const r = runShell("cron-run.sh", ["notifications"], dir);
      expect(r.status).toBe(0);
      expect(status(dir, "notifications")).toMatch(/^skipped /);
      expect(fs.existsSync(path.join(dir, "docker-called"))).toBe(false);
    } finally {
      holder.kill();
    }
  });
  it("can run twice in a row", () => {
    const dir = makeSandbox("cat >/dev/null; exit 0");
    expect(runShell("cron-run.sh", ["notifications"], dir).status).toBe(0);
    expect(runShell("cron-run.sh", ["notifications"], dir).status).toBe(0);
  });
  it("rejects unknown job names (exit 2)", () => {
    const dir = makeSandbox("exit 0");
    expect(runShell("cron-run.sh", ["../x"], dir).status).toBe(2);
    expect(runShell("cron-run.sh", [], dir).status).toBe(2);
  });
});

describe("cron-failed.sh", () => {
  it("calls the alert hook with the job name and always exits 0", () => {
    const dir = makeSandbox("exit 0");
    fs.writeFileSync(path.join(dir, "hook.sh"), `#!/usr/bin/env bash\necho "$@" > "${dir}/hook-args"\n`, { mode: 0o755 });
    expect(runShell("cron-failed.sh", ["notifications"], dir).status).toBe(0);
    expect(fs.readFileSync(path.join(dir, "hook-args"), "utf8").trim()).toBe("cron-failed notifications");
  });
  it("works without a hook and rejects bad names", () => {
    const dir = makeSandbox("exit 0");
    expect(runShell("cron-failed.sh", ["topup-reconcile"], dir).status).toBe(0);
    expect(runShell("cron-failed.sh", ["bad;name"], dir).status).toBe(2);
  });
});

describe("warmup.sh", () => {
  it("skips with exit 0 when the container has no WARMUP_SECRET", () => {
    const dir = makeSandbox('[ "$1" = exec ] && [ "$3" = printenv ] && exit 1; exit 0');
    const r = runShell("warmup.sh", [], dir);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("skipped");
  });
  it("retries and fails after the last try", () => {
    const dir = makeSandbox('if [ "$3" = printenv ]; then exit 0; fi; cat >/dev/null; exit 1');
    const r = runShell("warmup.sh", [], dir, { WARMUP_TRIES: "2", WARMUP_WAIT: "0" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("try 2/2 failed");
  });
  it("succeeds when the warm-up script succeeds", () => {
    const dir = makeSandbox("cat >/dev/null; exit 0");
    expect(runShell("warmup.sh", [], dir, { WARMUP_WAIT: "0" }).status).toBe(0);
  });
});

describe("install-cron.sh", () => {
  const run = (args: string[], dest: string) =>
    spawnSync("bash", [path.join(SCRIPTS, "install-cron.sh"), ...args], { encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH ?? "", SYSTEMD_DIR: dest } });
  it("installs all units, is idempotent, and uninstalls", () => {
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), "units-"));
    expect(run(["--no-systemctl"], dest).status).toBe(0);
    const names = fs.readdirSync(dest).sort();
    expect(names).toEqual([
      "storefront-cron-failed@.service",
      "storefront-cron@.service",
      "storefront-notifications-0630.timer",
      "storefront-notifications-0730.timer",
      "storefront-topup-reconcile.timer",
    ]);
    expect(run(["--no-systemctl"], dest).status).toBe(0);
    expect(fs.readdirSync(dest).length).toBe(5);
    expect(run(["--no-systemctl", "--uninstall"], dest).status).toBe(0);
    expect(fs.readdirSync(dest)).toEqual([]);
  });
  it("dry run changes nothing", () => {
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), "units-"));
    const r = run(["--dry-run", "--no-systemctl"], dest);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("[dry-run]");
    expect(fs.readdirSync(dest)).toEqual([]);
  });
  it("rejects unknown options", () => {
    expect(run(["--rm"], os.tmpdir()).status).toBe(2);
  });
});

describe("systemd units", () => {
  const read = (f: string) => fs.readFileSync(path.join(ROOT, "deploy/systemd", f), "utf8");
  it("timers fire at the required UTC times", () => {
    expect(read("storefront-notifications-0630.timer")).toContain("OnCalendar=*-*-* 06:30:00 UTC");
    expect(read("storefront-notifications-0730.timer")).toContain("OnCalendar=*-*-* 07:30:00 UTC");
    expect(read("storefront-topup-reconcile.timer")).toContain("OnCalendar=*-*-* 03:00:00 UTC");
  });
  it("topup is persistent, notifications are not", () => {
    expect(read("storefront-topup-reconcile.timer")).toMatch(/^Persistent=true$/m);
    expect(read("storefront-notifications-0630.timer")).toMatch(/^Persistent=false$/m);
  });
  it("the job unit alerts on failure, needs no host Node, and reads no env file", () => {
    const unit = read("storefront-cron@.service");
    expect(unit).toContain("OnFailure=storefront-cron-failed@%i.service");
    expect(unit).not.toMatch(/\/usr\/bin\/node|EnvironmentFile|--env-file/);
  });
});
