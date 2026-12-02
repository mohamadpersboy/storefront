/* eslint-disable */
// Phase 6 — facts read from the RUNNING mongod (root, read-only): proves the flags that were asked for are really in effect.
let failed = 0;
function pass(n) { print("PASS  " + n); }
function fail(n, why) { failed++; print("FAIL  " + n + "  -> " + why); }
const conn = connectAs(CFG.rootUser, CFG.rootPass, "admin");
const a = conn.getDB("admin");
const parsed = a.runCommand({ getCmdLineOpts: 1 }).parsed;
print("INFO  version " + a.runCommand({ buildInfo: 1 }).version + ", storage engine " + a.serverStatus().storageEngine.name);
parsed.security && parsed.security.authorization === "enabled" ? pass("authorization is enabled") : fail("authorization", J(parsed.security));
parsed.security && parsed.security.keyFile ? pass("keyFile is configured (" + parsed.security.keyFile + ")") : fail("keyFile", "not configured");
parsed.replication && parsed.replication.replSet === CFG.rs ? pass("replSet name is " + CFG.rs) : fail("replSet", J(parsed.replication));
const cacheBytes = a.serverStatus().wiredTiger.cache["maximum bytes configured"];
if (CFG.expectedCacheGb) {
  const want = Number(CFG.expectedCacheGb) * 1024 * 1024 * 1024;
  Math.abs(cacheBytes - want) / want < 0.01 ? pass("WiredTiger cache = " + (cacheBytes / 1073741824).toFixed(2) + " GiB (expected " + CFG.expectedCacheGb + ")") : fail("WiredTiger cache", "got " + cacheBytes + " bytes, expected " + want);
} else print("INFO  WiredTiger cache " + (cacheBytes / 1073741824).toFixed(2) + " GiB");
const oplogMax = conn.getDB("local").getCollection("oplog.rs").stats().maxSize;
if (CFG.expectedOplogMb) {
  Math.abs(oplogMax / 1048576 - Number(CFG.expectedOplogMb)) < 2 ? pass("oplog size = " + Math.round(oplogMax / 1048576) + " MB") : fail("oplog size", "got " + Math.round(oplogMax / 1048576) + " MB expected " + CFG.expectedOplogMb);
} else print("INFO  oplog " + Math.round(oplogMax / 1048576) + " MB");
const cfg = a.runCommand({ replSetGetConfig: 1 }).config;
(cfg.members.length === 1 && cfg.members[0].host === CFG.rsHost) ? pass("rs member host is " + cfg.members[0].host + " (resolvable on the db network)") : fail("rs member host", J(cfg.members.map((m) => m.host)));
print(failed === 0 ? "RESULT: RUNTIME FACTS OK" : "RESULT: " + failed + " FAILED");
quit(failed === 0 ? 0 : 1);
