// Phase 6 — how long does a process killed in the middle of a transaction block writes to the SAME document?
// Needs MONGODB_URI (app user, local). Writes only to the scratch collection `lock_measure`.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { MongoClient, ObjectId } = require("mongodb");
const uri = process.env.MONGODB_URI;
if (!uri) { console.error("MONGODB_URI required"); process.exit(2); }
const host = new URL(uri).hostname;
if (host !== "127.0.0.1" && host !== "localhost") { console.error("local only"); process.exit(2); }
const c = new MongoClient(uri); await c.connect();
const col = c.db().collection("lock_measure"); await col.deleteMany({});
const _id = new ObjectId(); await col.insertOne({ _id, balance: 100000 });
const child = spawn(process.execPath, ["-e", `
  const { MongoClient, ObjectId } = require(${JSON.stringify(require.resolve("mongodb"))});
  (async () => { const c = new MongoClient(process.env.U); await c.connect(); const s = c.startSession(); s.startTransaction();
    await c.db().collection("lock_measure").updateOne({ _id: new ObjectId(process.env.I) }, { $inc: { balance: -60000 } }, { session: s });
    console.log("READY"); setInterval(() => {}, 1000); })();`], { env: { ...process.env, U: uri, I: String(_id) }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((r) => child.stdout.on("data", (d) => String(d).includes("READY") && r()));
child.kill("SIGKILL"); await new Promise((r) => child.once("exit", r));
const seen = (await col.findOne({ _id })).balance;
const t0 = Date.now();
await col.updateOne({ _id }, { $inc: { balance: 0 } });
const blocked = Date.now() - t0;
const final = (await col.findOne({ _id })).balance;
await col.deleteMany({}); await c.close();
console.log(`lock-measure: balance seen right after kill=${seen}, follow-up write on the same document blocked ${blocked} ms, final balance=${final}`);
process.exit(seen === 100000 && final === 100000 ? 0 : 1);
