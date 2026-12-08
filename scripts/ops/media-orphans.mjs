#!/usr/bin/env node
// Orphan media report. DRY RUN by default: it only lists files on the FTP host
// that no database document references. It deletes only with --apply.
//
// Needs (from the environment, never from arguments):
//   MONGODB_URI, FTP_HOST, FTP_PORT, FTP_USER, FTP_PASSWORD, FTP_ROOT_DIR
//   optional: FTP_SECURE=explicit
// Needs `npm ci` first (mongodb and basic-ftp come from node_modules).
//
// Usage: node scripts/ops/media-orphans.mjs [--older-than-hours 24] [--apply]
import { Client } from "basic-ftp";
import { MongoClient } from "mongodb";
import { addReferencedKeys, findOrphans } from "./media-orphans-lib.mjs";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const hoursIndex = args.indexOf("--older-than-hours");
const hours = hoursIndex >= 0 ? Number(args[hoursIndex + 1]) : 24;
if (!Number.isFinite(hours) || hours < 1) {
  console.error("--older-than-hours must be a number >= 1");
  process.exit(2);
}
for (const name of ["MONGODB_URI", "FTP_HOST", "FTP_USER", "FTP_PASSWORD", "FTP_ROOT_DIR"]) {
  if (!process.env[name]) {
    console.error(`${name} is not set`);
    process.exit(2);
  }
}

const root = `/${process.env.FTP_ROOT_DIR.replace(/^\/+|\/+$/g, "")}`.replace(/^\/$/, "");
const ftp = new Client(20_000);
const mongo = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });

try {
  // 1) every key the database references (all collections, all fields)
  await mongo.connect();
  const db = mongo.db();
  const referenced = new Set();
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  for (const { name } of collections) {
    for await (const doc of db.collection(name).find({})) addReferencedKeys(referenced, doc);
  }

  // 2) every file on the FTP host
  await ftp.access({
    host: process.env.FTP_HOST,
    port: Number(process.env.FTP_PORT ?? 21),
    user: process.env.FTP_USER,
    password: process.env.FTP_PASSWORD,
    secure: process.env.FTP_SECURE === "explicit",
  });
  const remote = [];
  for (const folder of await ftp.list(root || "/")) {
    if (!folder.isDirectory || !/^[a-z0-9-]+$/.test(folder.name)) continue;
    for (const file of await ftp.list(`${root}/${folder.name}`)) {
      if (!file.isFile) continue;
      remote.push({ key: `${folder.name}/${file.name}`, modifiedAt: file.modifiedAt ?? null });
    }
  }

  const { orphans, skipped } = findOrphans(remote, referenced, { minAgeMs: hours * 3_600_000 });
  console.log(`remote files: ${remote.length}, referenced keys in DB: ${referenced.size}`);
  console.log(`skipped: ${JSON.stringify(skipped)}`);
  console.log(`orphans older than ${hours}h: ${orphans.length}`);
  for (const key of orphans) console.log(`  ${key}`);

  if (!apply) {
    console.log("DRY RUN: nothing was deleted. Add --apply to delete the files listed above.");
  } else {
    let deleted = 0;
    for (const key of orphans) {
      try { await ftp.remove(`${root}/${key}`, true); deleted += 1; } catch { console.error(`failed: ${key}`); }
    }
    console.log(`deleted: ${deleted} of ${orphans.length}`);
  }
} catch (error) {
  console.error(`orphan report failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
} finally {
  ftp.close();
  await mongo.close().catch(() => undefined);
}
