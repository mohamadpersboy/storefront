/* eslint-disable */
// Shared helpers for the mongosh tools. Concatenated AFTER a prelude that defines CFG (and SCHEMA / MANIFEST when needed).
// Run with:  mongosh --quiet --nodb  (the tools open their own connections; passwords arrive through stdin only).
function enc(s) { return encodeURIComponent(s); }
function uriFor(user, pass, dbName) {
  return "mongodb://" + (user ? enc(user) + ":" + enc(pass) + "@" : "") + CFG.hosts + "/" + (dbName || "admin") +
    "?replicaSet=" + CFG.rs + "&authSource=admin&serverSelectionTimeoutMS=8000";
}
function connectAs(user, pass, dbName) { return new Mongo(uriFor(user, pass, dbName)); }
function J(x) { return EJSON.stringify(x, { relaxed: false }); }
function out(m) { print(m); }
// Text indexes are stored as {_fts:"text", _ftsx:1} + weights; normalise back to {field:"text"} so they compare.
function normKey(ix) {
  if (ix.weights) { const k = {}; Object.keys(ix.weights).forEach((f) => { k[f] = "text"; }); return k; }
  return ix.key;
}
// A comparable signature of an index (name is ignored on purpose: only what changes behaviour).
function idxSig(ix) {
  const o = {
    key: normKey(ix),
    unique: ix.unique === true,
    sparse: ix.sparse === true,
    partial: ix.partialFilterExpression || null,
    ttl: ix.expireAfterSeconds === undefined ? null : ix.expireAfterSeconds,
  };
  return J(o);
}
function userCollections(database) {
  return database.getCollectionInfos({ type: "collection" }, true).map((c) => c.name).filter((n) => !n.startsWith("system.")).sort();
}
