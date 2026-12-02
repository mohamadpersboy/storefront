/* eslint-disable */
// Phase 6 — authentication, least privilege and replica-set health against a REAL MongoDB (mongosh version).
// Prints PASS/FAIL per check, never a password. Exit 1 if anything fails.
let failed = 0;
function pass(n) { print("PASS  " + n); }
function fail(n, why) { failed++; print("FAIL  " + n + "  -> " + why); }
function ok(n, fn) { try { fn(); pass(n); } catch (e) { fail(n, (e.codeName || e.name) + ": " + String(e.message).slice(0, 90)); } }
function denied(n, fn) {
  try { fn(); fail(n, "operation SUCCEEDED but must be denied"); }
  catch (e) { (e.code === 13 || e.codeName === "Unauthorized") ? pass(n) : fail(n, "denied with unexpected error " + (e.codeName || e.name) + ": " + String(e.message).slice(0, 70)); }
}
const APP_DB = CFG.appDb;
const probe = "verify_probe_" + new Date().getTime();
const root = connectAs(CFG.rootUser, CFG.rootPass, APP_DB);
const app = connectAs(CFG.appUser, CFG.appPass, APP_DB);
const backup = connectAs(CFG.backupUser, CFG.backupPass, APP_DB);
const anon = connectAs(null, null, APP_DB);

print("== replica set (root) ==");
const st = root.getDB("admin").runCommand({ replSetGetStatus: 1 });
(st.set === CFG.rs && st.members.length === 1 && st.members[0].stateStr === "PRIMARY") ? pass("rs " + CFG.rs + ": 1 member, PRIMARY, health ok") : fail("replica set", J({ set: st.set, m: (st.members || []).map((m) => m.stateStr) }));
const hello = root.getDB("admin").runCommand({ hello: 1 });
(hello.isWritablePrimary && hello.setName === CFG.rs) ? pass("hello: writable primary of " + CFG.rs) : fail("hello", J(hello));
print("INFO  mongod version " + root.getDB("admin").runCommand({ buildInfo: 1 }).version);
const rc = root.getDB(APP_DB).getCollection(probe);
rc.deleteMany({}); rc.insertOne({ _id: "seed", n: 1 });

print("== not authenticated ==");
ok("ping works without login (hello/ping are public)", () => anon.getDB("admin").runCommand({ ping: 1 }));
denied("anonymous find on app db", () => anon.getDB(APP_DB).getCollection(probe).findOne({}));
denied("anonymous insert on app db", () => anon.getDB(APP_DB).getCollection(probe).insertOne({ x: 1 }));
denied("anonymous createUser", () => { const r = anon.getDB("admin").runCommand({ createUser: "evil", pwd: "x", roles: ["root"] }); if (r.ok !== 1) throw Object.assign(new Error(r.errmsg), { code: r.code, codeName: r.codeName }); });
denied("anonymous replSetGetStatus", () => { const r = anon.getDB("admin").runCommand({ replSetGetStatus: 1 }); if (r.ok !== 1) throw Object.assign(new Error(r.errmsg), { code: r.code, codeName: r.codeName }); });

print("== application user (least privilege) ==");
const ac = app.getDB(APP_DB).getCollection(probe);
function cmd(conn, db, c) { const r = conn.getDB(db).runCommand(c); if (r.ok !== 1) throw Object.assign(new Error(r.errmsg), { code: r.code, codeName: r.codeName }); return r; }
ok("app: insert / find / update / delete on app db", () => {
  ac.insertOne({ _id: "a", v: 1 }); ac.updateOne({ _id: "a" }, { $set: { v: 2 } });
  if (ac.findOne({ _id: "a" }).v !== 2) throw new Error("update not visible"); ac.deleteOne({ _id: "a" });
});
ok("app: createCollection + createIndex (partial unique like WalletTransaction)", () => {
  app.getDB(APP_DB).createCollection(probe + "_idx");
  app.getDB(APP_DB).getCollection(probe + "_idx").createIndex({ k: 1 }, { unique: true, partialFilterExpression: { k: { $type: "string" } } });
});
ok("app: multi-document transaction COMMITS", () => {
  const s = app.startSession(); const sc = s.getDatabase(APP_DB).getCollection(probe);
  s.startTransaction(); sc.insertOne({ _id: "tx1" }); sc.insertOne({ _id: "tx2" }); s.commitTransaction(); s.endSession();
  if (ac.countDocuments({ _id: { $in: ["tx1", "tx2"] } }) !== 2) throw new Error("commit not visible");
});
ok("app: transaction with a failure in the middle ROLLS BACK completely", () => {
  const s = app.startSession(); const sc = s.getDatabase(APP_DB).getCollection(probe); let threw = false;
  s.startTransaction();
  try { sc.insertOne({ _id: "rb1" }); sc.insertOne({ _id: "tx1" }); s.commitTransaction(); } catch (e) { threw = true; try { s.abortTransaction(); } catch (_) {} }
  s.endSession();
  if (!threw) throw new Error("duplicate _id did not fail");
  if (ac.countDocuments({ _id: "rb1" }) !== 0) throw new Error("rb1 survived the rollback");
});
denied("app: dropCollection", () => app.getDB(APP_DB).getCollection(probe + "_idx").drop());
denied("app: dropDatabase", () => cmd(app, APP_DB, { dropDatabase: 1 }));
denied("app: renameCollection", () => cmd(app, "admin", { renameCollection: APP_DB + "." + probe, to: APP_DB + "." + probe + "_renamed" }));
denied("app: read other database", () => app.getDB("other_db").getCollection("x").findOne({}));
denied("app: write other database", () => app.getDB("other_db").getCollection("x").insertOne({ a: 1 }));
denied("app: read admin.system.users", () => app.getDB("admin").getCollection("system.users").findOne({}));
denied("app: read local.oplog.rs", () => app.getDB("local").getCollection("oplog.rs").findOne({}));
denied("app: createUser", () => cmd(app, "admin", { createUser: "evil2", pwd: "x", roles: ["root"] }));
denied("app: grantRolesToUser (self-escalation)", () => cmd(app, "admin", { grantRolesToUser: CFG.appUser, roles: [{ role: "root", db: "admin" }] }));
denied("app: serverStatus", () => cmd(app, "admin", { serverStatus: 1 }));

print("== backup user (read-only) ==");
const bc = backup.getDB(APP_DB).getCollection(probe);
ok("backup: find / listCollections / listIndexes on app db", () => { bc.findOne({ _id: "seed" }); backup.getDB(APP_DB).getCollectionInfos(); bc.getIndexes(); });
ok("backup: can read local.oplog.rs (needed for mongodump --oplog)", () => backup.getDB("local").getCollection("oplog.rs").findOne({}));
denied("backup: insert", () => bc.insertOne({ _id: "nope" }));
denied("backup: update", () => bc.updateOne({ _id: "seed" }, { $set: { n: 9 } }));
denied("backup: delete", () => bc.deleteOne({ _id: "seed" }));
denied("backup: createIndex", () => bc.createIndex({ zz: 1 }));
denied("backup: dropCollection", () => bc.drop());
denied("backup: createUser", () => cmd(backup, "admin", { createUser: "evil3", pwd: "x", roles: ["root"] }));

[probe, probe + "_idx", probe + "_renamed"].forEach((n) => { try { root.getDB(APP_DB).getCollection(n).drop(); } catch (e) {} });
print(failed === 0 ? "\nRESULT: ALL CHECKS PASSED" : "\nRESULT: " + failed + " CHECK(S) FAILED");
quit(failed === 0 ? 0 : 1);
