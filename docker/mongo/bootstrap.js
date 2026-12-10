/* eslint-disable */
// Phase 6 — Idempotent MongoDB bootstrap (run INSIDE the mongo container via mongosh, from stdin).
// The caller prepends:  const CFG = { rsName, rsHost, rootUser, rootPass, appDb, appUser, appPass,
//                                     backupUser, backupPass };
// It uses the localhost exception for the very first run (no users yet), then authenticates.
// Safe to run again: it only creates what is missing and re-syncs passwords/roles.
// Nothing here prints a password.

function log(m) { print("[bootstrap] " + m); }
function fail(m) { print("[bootstrap] FATAL: " + m); quit(1); }

const adminDb = db.getSiblingDB("admin");

// true ONLY if auth really succeeded. mongosh returns { ok: 1 } and THROWS on bad credentials;
// the legacy shell returned 1 (or 0 on failure). Anything else counts as a failure.
function tryAuth() {
  try {
    const r = adminDb.auth(CFG.rootUser, CFG.rootPass);
    return r === 1 || (r !== null && typeof r === "object" && r.ok === 1);
  } catch (e) { return false; }
}

function waitPrimary(seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    try { if (db.hello().isWritablePrimary) return true; } catch (e) { /* not ready */ }
    sleep(500);
  }
  return false;
}

// 1) Replica set -------------------------------------------------------------------------
let authed = tryAuth();
let hello = db.hello();
if (!hello.setName) {
  log("initiating replica set " + CFG.rsName + " (member " + CFG.rsHost + ")");
  const r = rs.initiate({ _id: CFG.rsName, members: [{ _id: 0, host: CFG.rsHost }] });
  if (r.ok !== 1) fail("rs.initiate failed: " + JSON.stringify(r));
} else if (hello.setName !== CFG.rsName) {
  fail("replica set name is " + hello.setName + ", expected " + CFG.rsName);
} else {
  log("replica set " + hello.setName + " already initiated");
}
if (!waitPrimary(60)) fail("no PRIMARY within 60s");
log("PRIMARY ready");

// 2) Root user (localhost exception only works while there are no users) -----------------
if (!authed) {
  try {
    adminDb.createUser({ user: CFG.rootUser, pwd: CFG.rootPass, roles: [{ role: "root", db: "admin" }] });
    log("root user created");
  } catch (e) {
    fail("cannot create root user and cannot authenticate with the given root password (" + e.codeName + ")");
  }
  if (!tryAuth()) fail("created root user but authentication failed");
} else {
  log("root user authenticated");
}

// 3) Least-privilege application role: data access on the app database ONLY --------------
//    No drop*, no rename*, no user/role admin, no other database, no admin database.
const appPrivileges = [
  {
    resource: { db: CFG.appDb, collection: "" },
    actions: ["find", "insert", "update", "remove", "createCollection", "createIndex",
              "listCollections", "listIndexes", "collStats", "dbStats", "killCursors"],
  },
];
if (adminDb.getRole("storefrontApp")) {
  adminDb.updateRole("storefrontApp", { privileges: appPrivileges, roles: [] });
  log("role storefrontApp updated");
} else {
  adminDb.createRole({ role: "storefrontApp", privileges: appPrivileges, roles: [] });
  log("role storefrontApp created");
}

function upsertUser(user, pwd, roles) {
  if (adminDb.getUser(user)) {
    adminDb.updateUser(user, { pwd: pwd, roles: roles });
    log("user " + user + " updated (password + roles synced)");
  } else {
    adminDb.createUser({ user: user, pwd: pwd, roles: roles });
    log("user " + user + " created");
  }
}

// 4) Application user (authSource=admin) and Backup user (read-only built-in `backup` role)
upsertUser(CFG.appUser, CFG.appPass, [{ role: "storefrontApp", db: "admin" }]);
upsertUser(CFG.backupUser, CFG.backupPass, [{ role: "backup", db: "admin" }]);

// 5) Summary (names and roles only) --------------------------------------------------------
const summary = adminDb.getUsers().users.map((u) => ({ user: u.user, roles: u.roles.map((r) => r.role + "@" + r.db) }));
print("[bootstrap] USERS " + JSON.stringify(summary));
print("[bootstrap] DONE");
