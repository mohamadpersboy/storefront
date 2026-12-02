// Phase 6 — NEGATIVE TEST helper: damages the restored rehearsal copy so the check can be proven non-vacuous.
// Refuses unless the database ends with _rehearsal_dst.
if (!/_rehearsal_dst$/.test(CFG.db)) { print("REFUSED: not a rehearsal destination: " + CFG.db); quit(2); }
const c = connectAs(CFG.rootUser, CFG.rootPass, CFG.db); const d = c.getDB(CFG.db);
const names = userCollections(d).filter((n) => d.getCollection(n).countDocuments({}) > 5);
const a = d.getCollection(names[0]), b = d.getCollection(names[1]), x = d.getCollection(names[2]);
const first = a.find().sort({ _id: 1 }).limit(1).toArray()[0];
a.deleteOne({ _id: first._id });                                    // missing document (count + sample)
b.updateOne({}, { $set: { fa: "TAMPERED" } });                      // changed content (sample + dbHash)
const ix = x.getIndexes().find((i) => i.name !== "_id_" && !i.unique);
if (ix) x.dropIndex(ix.name);                                       // missing index
print("damaged: -1 doc in " + names[0] + ", content in " + names[1] + ", index " + (ix ? ix.name : "-") + " in " + names[2]);
