import { randomUUID } from "node:crypto";
import { Readable, Writable } from "node:stream";
import { Client } from "basic-ftp";
import { env } from "@/config/env";

const FTP_TIMEOUT_MS = 15_000;
const SAFE_ID = /^[a-z0-9-]+\/[a-f0-9-]+\.webp$/;

function newClient() {
  const client = new Client(FTP_TIMEOUT_MS);
  client.ftp.verbose = false;
  return client;
}

async function withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const client = newClient();
  try {
    await client.access({
      host: env.FTP_HOST,
      port: env.FTP_PORT,
      user: env.FTP_USER,
      password: env.FTP_PASSWORD,
      secure: false,
    });
    return await fn(client);
  } finally {
    client.close();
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

export async function removeMedia(publicId: string): Promise<void> {
  if (!SAFE_ID.test(publicId)) throw new Error("Invalid media id");
  await withClient((client) => client.remove(joinRemote(env.FTP_ROOT_DIR, publicId)).then(() => undefined));
}

export async function readMedia(publicId: string, maxBytes: number): Promise<Buffer | null> {
  if (!SAFE_ID.test(publicId)) return null;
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
