// Phase 6 — builds a SYNTHETIC dataset (no real data) in CFG.seedDb: every collection and index of the app
// (from SCHEMA, generated from the Mongoose models) + CFG.docsPerCollection documents each.
// Persian text, mixed numeric types, dates, ObjectIds, nested/array fields, long strings, partial-unique cases.
// Refuses to run unless the database name ends with "_rehearsal_src" (never touches app data).
if (!/_rehearsal_src$/.test(CFG.seedDb)) { print("REFUSED: seed db must end with _rehearsal_src, got " + CFG.seedDb); quit(2); }
const conn = connectAs(CFG.rootUser, CFG.rootPass, CFG.seedDb);
const d = conn.getDB(CFG.seedDb);
const N = CFG.docsPerCollection || 25;
const FAR_FUTURE = new Date(Date.now() + 10 * 365 * 86400000);
const BASE = Date.UTC(2026, 0, 1);

function setPath(obj, path, val) {
  const parts = path.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) { cur[parts[i]] = cur[parts[i]] || {}; cur = cur[parts[i]]; }
  cur[parts[parts.length - 1]] = val;
}
d.dropDatabase();
let totalDocs = 0, totalIdx = 0;
for (const [coll, spec] of Object.entries(SCHEMA.collections)) {
  d.createCollection(coll);
  for (const ix of spec.indexes) { d.getCollection(coll).createIndex(ix.key, ix.options || {}); totalIdx++; }
  const ttlFields = spec.indexes.filter((i) => i.options && i.options.expireAfterSeconds !== undefined).flatMap((i) => Object.keys(i.key));
  const uniqFields = [...new Set(spec.indexes.filter((i) => i.options && i.options.unique).flatMap((i) => Object.keys(i.key)))];
  const docs = [];
  for (let i = 1; i <= N; i++) {
    const doc = {
      seed: "rehearsal",
      fa: "فرش دستباف شماره " + i + " — ۱۲۳۴۵۶۷۸۹۰ ‌نیم‌فاصله",
      i32: i, dbl: i * 12.5, i64: NumberLong(String(BigInt("9007199254740993") + BigInt(i))), dec: NumberDecimal("" + i + ".25"),
      at: new Date(BASE + i * 86400000), flag: i % 2 === 0, nil: null,
      ref: new ObjectId(), tags: ["a", "b", "فرش", i], nested: { a: i, b: { c: "x" + i, d: [1, 2, 3] } },
      big: "x".repeat(2000),
    };
    for (const f of uniqFields) setPath(doc, f, "u-" + coll + "-" + f + "-" + i);
    for (const f of ttlFields) setPath(doc, f, FAR_FUTURE);
    docs.push(doc);
  }
  if (coll === "wallettransactions") {
    // partial unique index: many documents WITHOUT an idempotencyKey must be allowed
    for (let i = 0; i < 3; i++) docs.push({ seed: "rehearsal", user: new ObjectId(), type: "credit", amount: 1, note: "no-key-" + i });
    for (const x of docs.slice(0, N)) { x.idempotencyKey = "key-" + new ObjectId().toString(); }
  }
  d.getCollection(coll).insertMany(docs);
  totalDocs += docs.length;
}
print("[seed] db=" + CFG.seedDb + " collections=" + Object.keys(SCHEMA.collections).length + " indexes=" + totalIdx + " documents=" + totalDocs);
print("[seed] DONE");
