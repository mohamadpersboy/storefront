import { randomUUID } from "node:crypto";
import { Readable, Writable } from "node:stream";
import { Client } from "basic-ftp";
import { env } from "@/config/env";
import { readLocal, trashLocal, writeLocal } from "@/lib/media/local-storage";
import { isMediaKeyReferenced } from "@/lib/media/references";

// This module is the media storage adapter: every caller imports from here.
// MEDIA_DRIVER=local sends the file operations to local-storage.ts; the default is FTP.
const isLocal = () => env.MEDIA_DRIVER === "local";

const FTP_TIMEOUT_MS = 15_000;
const MAX_FTP_CONNECTIONS = 4;
export const SAFE_MEDIA_ID = /^[a-z0-9-]+\/[a-f0-9-]+\.webp$/;
const SAFE_ID = SAFE_MEDIA_ID;

// Bounded concurrency: ParsPack shared FTP accounts allow few parallel logins.
let activeConnections = 0;
const waiters: Array<() => void> = [];

async function acquireSlot(): Promise<void> {
  if (activeConnections < MAX_FTP_CONNECTIONS) {
    activeConnections += 1;
    return;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
}

function releaseSlot(): void {
  const next = waiters.shift();
  if (next) next();
  else activeConnections -= 1;
}

function newClient() {
  const client = new Client(FTP_TIMEOUT_MS);
  client.ftp.verbose = false;
  return client;
}

export function ftpAccessOptions() {
  const explicitTls = env.FTP_SECURE === "explicit";
  return {
    host: env.FTP_HOST,
    port: env.FTP_PORT,
    user: env.FTP_USER,
    password: env.FTP_PASSWORD,
    secure: explicitTls,
    ...(explicitTls
      ? {
          secureOptions: {
            servername: env.FTP_HOST,
            rejectUnauthorized: env.FTP_TLS_REJECT_UNAUTHORIZED !== "false",
          },
        }
      : {}),
  };
}

async function withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  await acquireSlot();
  const client = newClient();
  try {
    await client.access(ftpAccessOptions());
    return await fn(client);
  } finally {
    client.close();
    releaseSlot();
  }
}

function joinRemote(...parts: string[]) {
  const absolute = parts[0]?.startsWith("/") ?? false;
  const joined = parts.map((part) => part.replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/");
  return absolute ? `/${joined}` : joined;
}

export function mediaUrl(publicId: string): string {
  return `${env.FTP_PUBLIC_BASE_URL.replace(/\/+$/, "")}/${publicId}`;
}

export async function uploadMedia(folder: string, bytes: Buffer) {
  if (!/^[a-z0-9-]+$/.test(folder)) throw new Error("Invalid media folder");
  const publicId = `${folder}/${randomUUID()}.webp`;
  if (isLocal()) {
    await writeLocal(publicId, bytes);
    return { publicId, url: mediaUrl(publicId) };
  }
  const remotePath = joinRemote(env.FTP_ROOT_DIR, publicId);
  const remoteFolder = remotePath.slice(0, remotePath.lastIndexOf("/"));

  await withClient(async (client) => {
    await client.ensureDir(remoteFolder);
    const fileName = remotePath.slice(remotePath.lastIndexOf("/") + 1);
    const temporaryPath = `${fileName}.${randomUUID()}.uploading`;
    try {
      await client.uploadFrom(Readable.from([bytes]), temporaryPath);
      await client.rename(temporaryPath, fileName);
    } catch (error) {
      await client.remove(temporaryPath).catch(() => undefined);
      throw error;
    }
  });

  return { publicId, url: mediaUrl(publicId) };
}

/** Removes one file. A file that is already gone counts as success. */
export async function removeMedia(publicId: string): Promise<void> {
  if (!SAFE_ID.test(publicId)) throw new Error("Invalid media id");
  // Fail closed: never physically delete a key while any persisted record still references it.
  if (await isMediaKeyReferenced(publicId)) return;
  if (isLocal()) return trashLocal(publicId);
  await withClient((client) =>
    client.remove(joinRemote(env.FTP_ROOT_DIR, publicId), true).then(() => undefined),
  );
}

/** Removes many files over one connection. Returns the keys that failed. */
export async function removeManyMedia(publicIds: string[]): Promise<string[]> {
  const unique = [...new Set(publicIds)].filter((id) => SAFE_ID.test(id));
  if (unique.length === 0) return [];

  // Reference lookup errors must never turn into destructive cleanup.
  let deletable: string[];
  try {
    const checks = await Promise.all(unique.map(async (id) => ({ id, referenced: await isMediaKeyReferenced(id) })));
    deletable = checks.filter((check) => !check.referenced).map((check) => check.id);
  } catch {
    return unique;
  }
  if (deletable.length === 0) return [];
  if (isLocal()) {
    const results = await Promise.allSettled(deletable.map((id) => trashLocal(id)));
    return deletable.filter((_, index) => results[index].status === "rejected");
  }

  try {
    return await withClient(async (client) => {
      const failed: string[] = [];
      for (const id of deletable) {
        try {
          await client.remove(joinRemote(env.FTP_ROOT_DIR, id), true);
        } catch {
          failed.push(id);
        }
      }
      return failed;
    });
  } catch {
    return deletable;
  }
}

export async function readMedia(publicId: string, maxBytes: number): Promise<Buffer | null> {
  if (!SAFE_ID.test(publicId)) return null;
  if (isLocal()) return readLocal(publicId, maxBytes);
  return withClient(async (client) => {
    const remotePath = joinRemote(env.FTP_ROOT_DIR, publicId);
    let size: number;
    try { size = await client.size(remotePath); } catch { return null; }
    if (!Number.isSafeInteger(size) || size <= 0 || size > maxBytes) return null;

    const chunks: Buffer[] = [];
    let total = 0;
    const sink = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        total += chunk.length;
        if (total > maxBytes) return callback(new Error("Remote media exceeds limit"));
        chunks.push(Buffer.from(chunk));
        callback();
      },
    });
    try {
      await client.downloadTo(sink, remotePath);
      return Buffer.concat(chunks, total);
    } catch {
      return null;
    }
  });
}
