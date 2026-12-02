// Persistence marker: CFG.mode "write" stores {_id:"persist-marker", token}; "read" verifies it. Root, app database only.
const c = connectAs(CFG.rootUser, CFG.rootPass, CFG.appDb);
const col = c.getDB(CFG.appDb).getCollection("_verify_marker");
if (CFG.mode === "write") { col.replaceOne({ _id: "persist-marker" }, { _id: "persist-marker", token: CFG.token, at: new Date() }, { upsert: true }); print("MARKER written"); quit(0); }
const doc = col.findOne({ _id: "persist-marker" });
if (doc && doc.token === CFG.token) { print("MARKER present"); quit(0); }
print("MARKER MISSING"); quit(1);
