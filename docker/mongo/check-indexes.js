// Phase 6 — index validation and unique-index duplicate pre-check against SCHEMA (from the Mongoose models).
// CFG.checkDb = database to inspect (read-only). CFG.mode = "indexes" | "duplicates" | "both" (default both).
// Exit 1 on MISSING/MISMATCH indexes or on duplicates that would make a unique index build fail.
const conn = connectAs(CFG.rootUser, CFG.rootPass, CFG.checkDb);
const d = conn.getDB(CFG.checkDb);
const mode = CFG.mode || "both";
const existing = new Set(userCollections(d));
let problems = 0, warnings = 0;

if (mode === "indexes" || mode === "both") {
  print("== index check: " + CFG.checkDb + " ==");
  for (const [coll, spec] of Object.entries(SCHEMA.collections)) {
    if (!existing.has(coll)) { print("MISSING COLLECTION  " + coll); problems++; continue; }
    const actual = d.getCollection(coll).getIndexes().filter((i) => i.name !== "_id_");
    const actualSigs = new Map(actual.map((i) => [J(normKey(i)), idxSig(i)]));
    for (const ix of spec.indexes) {
      const expectedSig = idxSig(Object.assign({ key: ix.key }, ix.options || {}));
      const got = actualSigs.get(J(ix.key));
      if (!got) { print("MISSING INDEX       " + coll + " " + J(ix.key)); problems++; }
      else if (got !== expectedSig) { print("MISMATCH INDEX      " + coll + " " + J(ix.key) + "\n   expected " + expectedSig + "\n   actual   " + got); problems++; }
    }
    const expectedKeys = new Set(spec.indexes.map((i) => J(i.key)));
    for (const a of actual) if (!expectedKeys.has(J(normKey(a)))) { print("EXTRA INDEX (warn)  " + coll + " " + a.name); warnings++; }
  }
  for (const c of existing) if (!SCHEMA.collections[c]) { print("EXTRA COLLECTION (warn) " + c); warnings++; }
  // the financial invariant, spelled out
  const wt = d.getCollection("wallettransactions").getIndexes().find((i) => J(i.key) === J({ idempotencyKey: 1 }));
  const wtOk = wt && wt.unique === true && wt.partialFilterExpression && J(wt.partialFilterExpression) === J({ idempotencyKey: { $type: "string" } });
  print((wtOk ? "OK   " : "FAIL ") + "WalletTransaction.idempotencyKey is a UNIQUE index restricted to string values (partial)");
  if (!wtOk) problems++;
}

if (mode === "duplicates" || mode === "both") {
  print("== unique-index duplicate pre-check: " + CFG.checkDb + " ==");
  let checked = 0;
  for (const [coll, spec] of Object.entries(SCHEMA.collections)) {
    if (!existing.has(coll)) continue;
    for (const ix of spec.indexes.filter((i) => i.options && i.options.unique)) {
      checked++;
      const keys = Object.keys(ix.key);
      const pipeline = [];
      if (ix.options.partialFilterExpression) pipeline.push({ $match: ix.options.partialFilterExpression });
      // a unique index treats a missing field as null, so group on the raw field values (missing -> null)
      const idObj = {}; keys.forEach((k, n) => { idObj["k" + n] = "$" + k; });
      pipeline.push({ $group: { _id: idObj, n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }, { $limit: 5 });
      const dups = d.getCollection(coll).aggregate(pipeline, { allowDiskUse: true }).toArray();
      if (dups.length) { print("DUPLICATES          " + coll + " " + J(ix.key) + " e.g. " + J(dups[0])); problems++; }
    }
  }
  print("OK   " + checked + " unique indexes pre-checked" + (problems ? "" : ", no duplicates (index builds will succeed)"));
}
print((problems ? "RESULT: " + problems + " PROBLEM(S)" : "RESULT: INDEXES OK") + " (" + warnings + " warning(s))");
quit(problems ? 1 : 0);
