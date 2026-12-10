import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

/**
 * Staging/Phase 6 — docker/mongo/bootstrap.js: tryAuth() must return true ONLY when
 * adminDb.auth() really succeeded.
 *
 * Bug (REPRO): `adminDb.auth(...) === 1 || true` returned true for ANY non-throwing result,
 * even a failed one (e.g. 0). mongosh returns `{ ok: 1 }` on success and THROWS on bad
 * credentials; the legacy shell returned 1/0. The fix accepts both success shapes only.
 *
 * Fake mongosh objects only. No MongoDB, no real credentials.
 */
const SRC = fs.readFileSync(path.resolve(process.cwd(), "docker/mongo/bootstrap.js"), "utf8");

// ---------- 1) tryAuth() in isolation ----------
function loadTryAuth(authImpl: () => unknown): () => boolean {
  const m = SRC.match(/function tryAuth\(\) \{[\s\S]*?\n\}/);
  if (!m) throw new Error("tryAuth() not found in bootstrap.js");
  const ctx = vm.createContext({
    adminDb: { auth: authImpl },
    CFG: { rootUser: "test-root", rootPass: "test-pass" },
  });
  vm.runInContext(m[0], ctx);
  return (ctx as unknown as { tryAuth: () => boolean }).tryAuth;
}

describe("bootstrap.js tryAuth()", () => {
  it("1: mongosh success ({ ok: 1 }) -> true", () => {
    expect(loadTryAuth(() => ({ ok: 1 }))()).toBe(true);
  });

  it("2: legacy shell success (1) -> true", () => {
    expect(loadTryAuth(() => 1)()).toBe(true);
  });

  it("3: auth throws (mongosh: bad credentials) -> false", () => {
    expect(
      loadTryAuth(() => {
        throw new Error("Authentication failed.");
      })(),
    ).toBe(false);
  });

  it("4: auth returns 0 without throwing (legacy shell failure) -> false (REPRO of `|| true`)", () => {
    expect(loadTryAuth(() => 0)()).toBe(false);
  });

  it("5: other non-success results -> false", () => {
    expect(loadTryAuth(() => ({ ok: 0 }))()).toBe(false);
    expect(loadTryAuth(() => undefined)()).toBe(false);
    expect(loadTryAuth(() => null)()).toBe(false);
  });
});

// ---------- 2) whole script against a fake mongosh world ----------
class Quit extends Error {
  constructor(public code: number) {
    super("quit " + code);
  }
}

type AuthMode = "throws" | "returns-zero";
interface World {
  rsInitiated: boolean;
  rootExists: boolean;
  rootPasswordMatches: boolean; // does CFG.rootPass equal the stored root password?
  mode: AuthMode;
  authenticated: boolean;
  users: Set<string>;
  roles: Set<string>;
  createUserCalls: string[];
  forceAuthNeverSucceeds?: boolean; // auth always "fails" (even right after createUser)
}

function newWorld(over: Partial<World> = {}): World {
  return {
    rsInitiated: false,
    rootExists: false,
    rootPasswordMatches: true,
    mode: "throws",
    authenticated: false,
    users: new Set(),
    roles: new Set(),
    createUserCalls: [],
    ...over,
  };
}

function runBootstrap(world: World) {
  const logs: string[] = [];
  const unauthorized = () => Object.assign(new Error("Unauthorized"), { codeName: "Unauthorized" });
  const requireAuth = () => {
    if (world.rootExists && !world.authenticated) throw unauthorized();
  };
  const adminDb = {
    auth() {
      const ok = world.rootExists && world.rootPasswordMatches && !world.forceAuthNeverSucceeds;
      if (!ok) {
        if (world.mode === "throws") throw new Error("Authentication failed.");
        return 0;
      }
      world.authenticated = true;
      return world.mode === "throws" ? { ok: 1 } : 1;
    },
    createUser(o: { user: string }) {
      world.createUserCalls.push(o.user);
      if (o.user === "test-root" && !world.rootExists) {
        world.rootExists = true; // localhost exception: only while there are no users
        world.rootPasswordMatches = true;
        world.users.add(o.user);
        return;
      }
      requireAuth();
      if (world.users.has(o.user)) throw Object.assign(new Error("exists"), { codeName: "Location51003" });
      world.users.add(o.user);
    },
    getRole(n: string) {
      requireAuth();
      return world.roles.has(n) ? { role: n } : null;
    },
    createRole(o: { role: string }) {
      requireAuth();
      world.roles.add(o.role);
    },
    updateRole() {
      requireAuth();
    },
    getUser(n: string) {
      requireAuth();
      return world.users.has(n) ? { user: n } : null;
    },
    updateUser() {
      requireAuth();
    },
    getUsers() {
      requireAuth();
      return { users: [...world.users].map((u) => ({ user: u, roles: [{ role: "x", db: "admin" }] })) };
    },
  };
  const ctx = vm.createContext({
    CFG: {
      rsName: "rs0",
      rsHost: "mongo:27017",
      rootUser: "test-root",
      rootPass: "test-pass",
      appDb: "testdb",
      appUser: "test-app",
      appPass: "test-app-pass",
      backupUser: "test-backup",
      backupPass: "test-backup-pass",
    },
    db: {
      getSiblingDB: () => adminDb,
      hello: () => ({ setName: world.rsInitiated ? "rs0" : undefined, isWritablePrimary: true }),
    },
    rs: {
      initiate: () => {
        world.rsInitiated = true;
        return { ok: 1 };
      },
    },
    sleep: () => {},
    print: (m: string) => logs.push(String(m)),
    quit: (c: number) => {
      throw new Quit(c);
    },
  });
  let exitCode = 0;
  let uncaught: unknown = null;
  try {
    vm.runInContext(SRC, ctx);
  } catch (e) {
    if (e instanceof Quit) exitCode = e.code;
    else {
      uncaught = e;
      exitCode = 99;
    }
  }
  return { exitCode, logs, uncaught, world };
}

const has = (logs: string[], text: string) => logs.some((l) => l.includes(text));

describe("bootstrap.js flow (fake mongosh)", () => {
  it("6: first run (no users): creates root, role and users; exit 0", () => {
    const w = newWorld();
    const r = runBootstrap(w);
    expect(r.exitCode).toBe(0);
    expect(has(r.logs, "root user created")).toBe(true);
    expect(has(r.logs, "DONE")).toBe(true);
    expect([...w.users].sort()).toEqual(["test-app", "test-backup", "test-root"]);
    expect(w.rsInitiated).toBe(true);
  });

  it("7: re-run (root exists, right password): authenticates, does NOT create root again, exit 0", () => {
    const w = newWorld();
    expect(runBootstrap(w).exitCode).toBe(0);
    w.authenticated = false; // a new mongosh session starts unauthenticated
    const r = runBootstrap(w);
    expect(r.exitCode).toBe(0);
    expect(has(r.logs, "root user authenticated")).toBe(true);
    expect(w.createUserCalls.filter((u) => u === "test-root")).toHaveLength(1);
    expect(has(r.logs, "user test-app updated")).toBe(true);
  });

  it("8: re-run with a WRONG root password (auth throws): FATAL, exit 1", () => {
    const w = newWorld({ rootExists: true, rootPasswordMatches: false, rsInitiated: true, users: new Set(["test-root"]) });
    const r = runBootstrap(w);
    expect(r.exitCode).toBe(1);
    expect(has(r.logs, "FATAL: cannot create root user and cannot authenticate")).toBe(true);
  });

  it("9: wrong root password but auth returns 0 (no throw): FATAL, exit 1 (REPRO of `|| true`)", () => {
    const w = newWorld({ rootExists: true, rootPasswordMatches: false, rsInitiated: true, mode: "returns-zero", users: new Set(["test-root"]) });
    const r = runBootstrap(w);
    expect(r.uncaught).toBeNull();
    expect(r.exitCode).toBe(1);
    expect(has(r.logs, "FATAL")).toBe(true);
  });

  it("10: root created but authentication never succeeds: FATAL, exit 1 (REPRO of `|| true`)", () => {
    const w = newWorld({ mode: "returns-zero", forceAuthNeverSucceeds: true });
    const r = runBootstrap(w);
    expect(r.uncaught).toBeNull();
    expect(r.exitCode).toBe(1);
    expect(has(r.logs, "created root user but authentication failed")).toBe(true);
  });

  it("11: legacy-shell style success (returns 1) works for first run and re-run", () => {
    const w = newWorld({ mode: "returns-zero" });
    expect(runBootstrap(w).exitCode).toBe(0);
    w.authenticated = false;
    const r = runBootstrap(w);
    expect(r.exitCode).toBe(0);
    expect(has(r.logs, "root user authenticated")).toBe(true);
  });
});
