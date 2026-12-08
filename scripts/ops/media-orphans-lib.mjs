// Pure helpers for the orphan-media report. No I/O here, so they are easy to test.
export const MEDIA_KEY = /[a-z0-9-]+\/[a-f0-9-]{36}\.webp/g;
const SAFE_KEY = /^[a-z0-9-]+\/[a-f0-9-]{36}\.webp$/;

/** Collects every media key that appears anywhere inside the given documents. */
export function addReferencedKeys(into, doc) {
  const text = JSON.stringify(doc);
  for (const match of text.match(MEDIA_KEY) ?? []) into.add(match);
  return into;
}

/**
 * remoteFiles: [{ key, modifiedAt (Date|null) }]
 * Returns files that no document references and that are older than minAgeMs.
 * A file with an unknown age is never an orphan (we cannot prove it is old).
 */
export function findOrphans(remoteFiles, referenced, { minAgeMs, now = Date.now() }) {
  const orphans = [];
  const skipped = { referenced: 0, tooNew: 0, unknownAge: 0, unsafeName: 0 };
  for (const file of remoteFiles) {
    if (!SAFE_KEY.test(file.key)) { skipped.unsafeName += 1; continue; }
    if (referenced.has(file.key)) { skipped.referenced += 1; continue; }
    if (!file.modifiedAt) { skipped.unknownAge += 1; continue; }
    if (now - file.modifiedAt.getTime() < minAgeMs) { skipped.tooNew += 1; continue; }
    orphans.push(file.key);
  }
  return { orphans, skipped };
}
