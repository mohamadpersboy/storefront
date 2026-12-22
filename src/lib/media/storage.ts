// Media storage: every caller imports from here. Files live on the VPS disk
// (local-storage.ts). An object-storage driver can replace it behind this module.
import { randomUUID } from "node:crypto";
import { env } from "@/config/env";
import { readLocal, trashLocal, writeLocal } from "@/lib/media/local-storage";
import { isMediaKeyReferenced } from "@/lib/media/references";

export const SAFE_MEDIA_ID = /^[a-z0-9-]+\/[a-f0-9-]+\.webp$/;

export function mediaUrl(publicId: string): string {
  return `${env.MEDIA_PUBLIC_BASE_URL.replace(/\/+$/, "")}/${publicId}`;
}

export async function uploadMedia(folder: string, bytes: Buffer) {
  if (!/^[a-z0-9-]+$/.test(folder)) throw new Error("Invalid media folder");
  const publicId = `${folder}/${randomUUID()}.webp`;
  await writeLocal(publicId, bytes);
  return { publicId, url: mediaUrl(publicId) };
}

/** Moves one file to trash. A file that is already gone counts as success. */
export async function removeMedia(publicId: string): Promise<void> {
  if (!SAFE_MEDIA_ID.test(publicId)) throw new Error("Invalid media id");
  // Fail closed: never remove a key while any persisted record still references it.
  if (await isMediaKeyReferenced(publicId)) return;
  await trashLocal(publicId);
}

/** Returns the keys that failed. */
export async function removeManyMedia(publicIds: string[]): Promise<string[]> {
  const unique = [...new Set(publicIds)].filter((id) => SAFE_MEDIA_ID.test(id));
  const results = await Promise.allSettled(unique.map((id) => removeMedia(id)));
  return unique.filter((_, index) => results[index].status === "rejected");
}

export async function readMedia(publicId: string, maxBytes: number): Promise<Buffer | null> {
  if (!SAFE_MEDIA_ID.test(publicId)) return null;
  return readLocal(publicId, maxBytes);
}
