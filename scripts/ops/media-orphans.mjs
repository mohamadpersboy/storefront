#!/usr/bin/env node
// Orphan media report. DRY RUN by default: it lists files under <MEDIA_LOCAL_DIR>/public
// that no database document references. --apply moves them to trash.
//   MONGODB_URI, optional MEDIA_LOCAL_DIR (default /srv/media). Needs `npm ci` first.
import { mkdir, readdir, rename, stat, utimes } from "node:fs/promises";
import path from "node:path";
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
if (!process.env.MONGODB_URI) {
  console.error("MONGODB_URI is not set");
  process.exit(2);
}
const root = process.env.MEDIA_LOCAL_DIR ?? "/srv/media";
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

  // 2) every file in the public media directory
  const files = [];
  for (const folder of await readdir(path.join(root, "public"), { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    for (const file of await readdir(path.join(root, "public", folder.name), { withFileTypes: true })) {
      if (!file.isFile()) continue;
      const info = await stat(path.join(root, "public", folder.name, file.name));
      files.push({ key: `${folder.name}/${file.name}`, modifiedAt: info.mtime });
    }
  }

  const { orphans, skipped } = findOrphans(files, referenced, { minAgeMs: hours * 3_600_000 });
  console.log(`media files: ${files.length}, referenced keys in DB: ${referenced.size}`);
  console.log(`skipped: ${JSON.stringify(skipped)}`);
  console.log(`orphans older than ${hours}h: ${orphans.length}`);
  for (const key of orphans) console.log(`  ${key}`);

  if (!apply) {
    console.log("DRY RUN: nothing was deleted. Add --apply to delete the files listed above.");
  } else {
    let deleted = 0;
    for (const key of orphans) {
      // Same as the app: move to trash, the purge job deletes it after 30 days.
      try {
        const target = path.join(root, "trash", key);
        await mkdir(path.dirname(target), { recursive: true });
        await rename(path.join(root, "public", key), target);
        await utimes(target, new Date(), new Date());
        deleted += 1;
      } catch { console.error(`failed: ${key}`); }
    }
    console.log(`moved to trash: ${deleted} of ${orphans.length}`);
  }
} catch (error) {
  console.error(`orphan report failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
} finally {
  await mongo.close().catch(() => undefined);
}
