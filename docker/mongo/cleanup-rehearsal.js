// Phase 6.1 — drops ONLY rehearsal databases (names ending _rehearsal_src or _rehearsal_dst). Everything else is refused.
// CFG.mode = "list" (default, changes nothing) | "drop".
const conn = connectAs(CFG.rootUser, CFG.rootPass, "admin");
const admin = conn.getDB("admin");
const names = admin.runCommand({ listDatabases: 1, nameOnly: true }).databases.map((d) => d.name);
const targets = names.filter((n) => /_rehearsal_(src|dst)$/.test(n));
print("databases: " + names.join(", "));
print("rehearsal databases: " + (targets.length ? targets.join(", ") : "(none)"));
if (CFG.mode === "drop") {
  for (const n of targets) { conn.getDB(n).dropDatabase(); print("dropped " + n); }
  print("DONE (dropped " + targets.length + ")");
} else print("LIST ONLY (set MONGO_MODE=drop to delete the rehearsal databases listed above)");
