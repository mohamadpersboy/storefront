/**
 * Media on the local disk (MEDIA_DRIVER=local). Layout under MEDIA_LOCAL_DIR:
 *   public/<key>  served read-only by the web server
 *   tmp/          half-written uploads
 *   trash/<key>   removed files, purged later by scripts/ops/media-purge-trash.mjs
 * The root must already exist (a mounted volume). It is never created here, so a
 * missing mount fails loudly instead of writing into the container layer.
 */
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, rename, rm, stat, statfs, utimes } from "node:fs/promises";
import path from "node:path";
import { env } from "@/config/env";

const KEY = /^[a-z0-9-]+\/[a-f0-9-]+\.webp$/;

function locate(area: "public" | "trash", key: string): string {
  if (!KEY.test(key)) throw new Error("Invalid media id");
  return path.join(env.MEDIA_LOCAL_DIR, area, key);
}

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

async function ensureDir(...parts: string[]): Promise<string> {
  await stat(env.MEDIA_LOCAL_DIR); // throws when the volume is not mounted
  let current = env.MEDIA_LOCAL_DIR;
  for (const part of parts) {
    current = path.join(current, part);
    const created = await mkdir(current).then(() => true, (error: NodeJS.ErrnoException) => {
      if (error.code === "EEXIST") return false;
      throw error;
    });
    if (created) await chmod(current, 0o755);
    else if (!(await lstat(current)).isDirectory()) throw new Error("Unsafe media directory");
  }
  return current;
}

export async function writeLocal(key: string, bytes: Buffer): Promise<void> {
  const target = locate("public", key);
  await ensureDir("public", path.dirname(key));
  // Media shares the disk with MongoDB: stop uploads before the disk is full.
  const disk = await statfs(env.MEDIA_LOCAL_DIR);
  if (disk.bavail * disk.bsize < env.MEDIA_MIN_FREE_MB * 1024 * 1024) throw new Error("Not enough free disk space for media");
  const temporary = path.join(await ensureDir("tmp"), randomUUID());
  try {
    const file = await open(temporary, "wx", 0o644);
    try {
      await file.writeFile(bytes);
      await file.chmod(0o644); // independent of the process umask
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

/** null = no such file (or not a regular file within the size limit). Other errors throw. */
export async function readLocal(key: string, maxBytes: number): Promise<Buffer | null> {
  try {
    const file = await open(locate("public", key), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size <= 0 || info.size > maxBytes) return null;
      return await file.readFile();
    } finally {
      await file.close();
    }
  } catch (error) {
    if (isMissing(error) || (error as NodeJS.ErrnoException).code === "ELOOP") return null;
    throw error;
  }
}

/** Moves a file out of the public area. A file that is already gone counts as success. */
export async function trashLocal(key: string): Promise<void> {
  const source = locate("public", key);
  await ensureDir("trash", path.dirname(key));
  const target = locate("trash", key);
  try {
    await rename(source, target);
  } catch (error) {
    if (isMissing(error)) return;
    throw error;
  }
  const now = new Date();
  await utimes(target, now, now); // the purge age counts from removal, not upload
}
