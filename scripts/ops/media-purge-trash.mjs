#!/usr/bin/env node
// Deletes files that have been in <MEDIA_LOCAL_DIR>/trash for 30 days or more.
// DRY RUN by default. Usage: node scripts/ops/media-purge-trash.mjs [--apply]
import { lstat, readdir, unlink } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export async function purgeTrash(root, { apply = false, days = 30, now = Date.now() } = {}) {
  const trash = path.join(root, "trash");
  const expired = [];
  for (const folder of await readdir(trash, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    for (const name of await readdir(path.join(trash, folder.name))) {
      const file = path.join(trash, folder.name, name);
      const info = await lstat(file);
      if (!info.isFile() || now - info.mtimeMs < days * 86_400_000) continue;
      if (apply) await unlink(file);
      expired.push(`${folder.name}/${name}`);
    }
  }
  return expired;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const apply = process.argv.includes("--apply");
  const expired = await purgeTrash(process.env.MEDIA_LOCAL_DIR ?? "/srv/media", { apply });
  console.log(`${apply ? "deleted" : "DRY RUN, would delete"}: ${expired.length} file(s)`);
}
