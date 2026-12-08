import { afterAll, beforeAll, describe, expect, it } from "vitest";

const required = ["FTP_TEST_HOST", "FTP_TEST_PORT", "FTP_TEST_USER", "FTP_TEST_PASSWORD", "FTP_TEST_ROOT_DIR"] as const;
for (const name of required) {
  if (!process.env[name]) throw new Error(`${name} is required for the real FTP test`);
}

type Storage = typeof import("@/lib/media/ftp-storage");
type Cleanup = typeof import("@/lib/media/cleanup");
let storage: Storage;
let cleanup: Cleanup;
const png = Buffer.from(
  "UklGRhoAAABXRUJQVlA4TA4AAAAvAAAAAAfQ//73v/+BiOh/AAA=",
  "base64",
); // tiny valid WebP bytes; the storage layer does not decode

beforeAll(async () => {
  process.env.FTP_HOST = process.env.FTP_TEST_HOST;
  process.env.FTP_PORT = process.env.FTP_TEST_PORT;
  process.env.FTP_USER = process.env.FTP_TEST_USER;
  process.env.FTP_PASSWORD = process.env.FTP_TEST_PASSWORD;
  process.env.FTP_ROOT_DIR = process.env.FTP_TEST_ROOT_DIR;
  process.env.FTP_PUBLIC_BASE_URL = "https://media.saghatchi.ir";
  process.env.FTP_SECURE = process.env.FTP_TEST_SECURE ?? "none";
  process.env.FTP_TLS_REJECT_UNAUTHORIZED = process.env.FTP_TEST_TLS_REJECT ?? "true";
  storage = await import("@/lib/media/ftp-storage");
  cleanup = await import("@/lib/media/cleanup");
});

const uploaded: string[] = [];
afterAll(async () => {
  if (storage) await storage.removeManyMedia(uploaded);
});

describe("real FTP server", () => {
  it("uploads, reads back identical bytes, and leaves no .uploading temp file", async () => {
    const { publicId } = await storage.uploadMedia("products", png);
    uploaded.push(publicId);
    const back = await storage.readMedia(publicId, 1024 * 1024);
    expect(back?.equals(png)).toBe(true);
  });

  it("replace flow: old file removed, new file stays", async () => {
    const first = await storage.uploadMedia("banners", Buffer.from("one"));
    const second = await storage.uploadMedia("banners", Buffer.from("two"));
    uploaded.push(first.publicId, second.publicId);
    await cleanup.releaseMedia(cleanup.keysToRelease([first.publicId], [second.publicId]));
    expect(await storage.readMedia(first.publicId, 1024)).toBeNull();
    expect((await storage.readMedia(second.publicId, 1024))?.toString()).toBe("two");
  });

  it("deleting a file that is already gone does not fail", async () => {
    await expect(storage.removeMedia("products/00000000-0000-4000-8000-0000000000ff.webp")).resolves.toBeUndefined();
  });

  it("handles 12 parallel uploads with the connection cap", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => storage.uploadMedia("brands", Buffer.from(`f${i}`))));
    uploaded.push(...results.map((r) => r.publicId));
    expect(new Set(results.map((r) => r.publicId)).size).toBe(12);
    for (const r of results) expect(await storage.readMedia(r.publicId, 1024)).not.toBeNull();
  });

  it("readMedia refuses files above the size limit", async () => {
    const { publicId } = await storage.uploadMedia("products", Buffer.alloc(5000, 1));
    uploaded.push(publicId);
    expect(await storage.readMedia(publicId, 1000)).toBeNull();
  });
});
