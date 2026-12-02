/* eslint-disable */
// Phase 6 — migration evidence. Read-only on the inspected database.
//   CFG.mode = "manifest": describe CFG.db (per collection: exact count, index signatures, first/last 3 documents as
//              canonical EJSON, full-content sha256) and print one line "MANIFEST_JSON:<json>".
//   CFG.mode = "check":    compare CFG.db against MANIFEST (counts, indexes, samples, dbHash). Exit 1 on any difference.
// Credentials: CFG.readUser/readPass (use the read-only backup user).
// Full-content checksum: sha256 over EVERY document of every collection (sorted by _id, canonical EJSON), computed
// client-side with plain `find` — needs no special privilege, works on any server. (`dbHash` is not used: the
// built-in backup role does not grant it and it is unavailable on shared Atlas tiers.)
const conn = connectAs(CFG.readUser, CFG.readPass, CFG.db);
const d = conn.getDB(CFG.db);
const SAMPLE = 3;
const crypto = require("crypto");

function describeColl(name) {
  const c = d.getCollection(name);
  const first = c.find().sort({ _id: 1 }).limit(SAMPLE).toArray();
  const last = c.find().sort({ _id: -1 }).limit(SAMPLE).toArray();
  const seen = new Set(); const samples = [];
  for (const doc of first.concat(last)) { const k = J(doc._id); if (!seen.has(k)) { seen.add(k); samples.push(J(doc)); } }
  return {
    count: c.countDocuments({}),
    indexes: c.getIndexes().filter((i) => i.name !== "_id_").map(idxSig).sort(),
    samples,
    contentSha256: contentHash(c),
  };
}
function contentHash(c) {
  const h = crypto.createHash("sha256");
  c.find().sort({ _id: 1 }).forEach((doc) => { h.update(J(doc)); h.update("\n"); });
  return h.digest("hex");
}

if (CFG.mode === "manifest") {
  const colls = {};
  for (const n of userCollections(d)) colls[n] = describeColl(n);
  print("MANIFEST_JSON:" + JSON.stringify({ db: CFG.db, createdAt: new Date().toISOString(), collections: colls }));
  quit(0);
}

// ---- check ----
let diffs = 0, okColls = 0, totalDocs = 0, sampleChecks = 0, hashChecks = 0;
const target = new Set(userCollections(d));
print("== restore check: " + CFG.db + " vs manifest of " + MANIFEST.db + " ==");
for (const [name, exp] of Object.entries(MANIFEST.collections)) {
  if (!target.has(name)) { print("DIFF  " + name + ": collection MISSING in target"); diffs++; continue; }
  const got = describeColl(name);
  const issues = [];
  if (got.count !== exp.count) issues.push("count source=" + exp.count + " target=" + got.count);
  if (J(got.indexes) !== J(exp.indexes)) issues.push("indexes differ\n      source " + J(exp.indexes) + "\n      target " + J(got.indexes));
  const c = d.getCollection(name);
  for (const s of exp.samples) {
    sampleChecks++;
    const id = EJSON.parse(s)._id;
    const doc = c.findOne({ _id: id });
    if (!doc) issues.push("sample _id " + J(id) + " missing");
    else if (J(doc) !== s) issues.push("sample _id " + J(id) + " content differs");
  }
  hashChecks++;
  if (got.contentSha256 !== exp.contentSha256) issues.push("content checksum differs (source " + String(exp.contentSha256).slice(0, 12) + " target " + got.contentSha256.slice(0, 12) + ")");
  if (issues.length) { diffs += issues.length; print("DIFF  " + name + ": " + issues.join("; ")); }
  else { okColls++; totalDocs += got.count; print("OK    " + name + "  docs=" + got.count + "  indexes=" + got.indexes.length + "  sha256=" + got.contentSha256.slice(0, 12)); }
}
for (const n of target) if (!MANIFEST.collections[n]) print("NOTE  " + n + ": extra collection in target (not in manifest)");
print("SUMMARY collections_ok=" + okColls + "/" + Object.keys(MANIFEST.collections).length + " documents_compared=" + totalDocs + " sample_docs_checked=" + sampleChecks + " content_checksums_compared=" + hashChecks);
print(diffs ? "RESULT: " + diffs + " DIFFERENCE(S)" : "RESULT: IDENTICAL");
quit(diffs ? 1 : 0);
