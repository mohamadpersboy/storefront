import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { MEDIA_DRIVER: "local", MEDIA_LOCAL_DIR: "", MEDIA_MIN_FREE_MB: 0, FTP_PUBLIC_BASE_URL: "https://media.example.invalid" },
  referenced: vi.fn(async (_key: string) => false),
}));
vi.mock("@/config/env", () => ({ env: mocks.env }));
vi.mock("@/lib/media/references", () => ({ isMediaKeyReferenced: mocks.referenced }));

import { readMedia, removeManyMedia, removeMedia, uploadMedia } from "@/lib/media/ftp-storage";
// scripts/ is not in the Docker build context, so there must be no static import of it:
// `next build` type-checks test files too.
const purgeScript = path.resolve(process.cwd(), "scripts/ops/media-purge-trash.mjs");
const { purgeTrash } = (await import(/* @vite-ignore */ pathToFileURL(purgeScript).href)) as {
  purgeTrash: (root: string, options?: { apply?: boolean }) => Promise<string[]>;
};

const at = (...parts: string[]) => path.join(mocks.env.MEDIA_LOCAL_DIR, ...parts);

beforeEach(() => {
  mocks.env.MEDIA_LOCAL_DIR = mkdtempSync(path.join(tmpdir(), "media-"));
  mocks.referenced.mockResolvedValue(false);
});
afterEach(() => rmSync(mocks.env.MEDIA_LOCAL_DIR, { recursive: true, force: true }));

describe("local media driver", () => {
  it("writes a world-readable file and reads it back", async () => {
    const { publicId, url } = await uploadMedia("products", Buffer.from("img"));
    expect(url).toBe(`https://media.example.invalid/${publicId}`);
    expect(statSync(at("public", publicId)).mode & 0o777).toBe(0o644);
    await expect(readMedia(publicId, 10)).resolves.toEqual(Buffer.from("img"));
    await expect(readMedia(publicId, 2)).resolves.toBeNull();
  });

  it("refuses an upload when free disk space is below the limit", async () => {
    mocks.env.MEDIA_MIN_FREE_MB = Number.MAX_SAFE_INTEGER;
    await expect(uploadMedia("products", Buffer.from("a"))).rejects.toThrow("free disk space");
    mocks.env.MEDIA_MIN_FREE_MB = 0;
  });

  it("moves removed files to trash and keeps referenced ones", async () => {
    const a = await uploadMedia("products", Buffer.from("a"));
    await removeMedia(a.publicId);
    expect(existsSync(at("public", a.publicId))).toBe(false);
    expect(existsSync(at("trash", a.publicId))).toBe(true);

    const b = await uploadMedia("products", Buffer.from("b"));
    mocks.referenced.mockResolvedValue(true);
    await expect(removeManyMedia([b.publicId])).resolves.toEqual([]);
    expect(existsSync(at("public", b.publicId))).toBe(true);
  });

  it("does not follow a symlink and does not create a missing root", async () => {
    mkdirSync(at("public", "products"), { recursive: true });
    writeFileSync(at("secret"), "x");
    symlinkSync(at("secret"), at("public", "products", "abc.webp"));
    await expect(readMedia("products/abc.webp", 10)).resolves.toBeNull();

    mocks.env.MEDIA_LOCAL_DIR = at("not-mounted");
    await expect(uploadMedia("products", Buffer.from("a"))).rejects.toThrow();
    expect(existsSync(mocks.env.MEDIA_LOCAL_DIR)).toBe(false);
    mocks.env.MEDIA_LOCAL_DIR = path.dirname(mocks.env.MEDIA_LOCAL_DIR);
  });

  it("purges only trash older than 30 days, and only with apply", async () => {
    mkdirSync(at("trash", "products"), { recursive: true });
    writeFileSync(at("trash", "products", "old.webp"), "x");
    writeFileSync(at("trash", "products", "new.webp"), "x");
    const old = new Date(Date.now() - 31 * 86_400_000);
    utimesSync(at("trash", "products", "old.webp"), old, old);

    await expect(purgeTrash(mocks.env.MEDIA_LOCAL_DIR)).resolves.toEqual(["products/old.webp"]);
    expect(existsSync(at("trash", "products", "old.webp"))).toBe(true);
    await purgeTrash(mocks.env.MEDIA_LOCAL_DIR, { apply: true });
    expect(existsSync(at("trash", "products", "old.webp"))).toBe(false);
    expect(existsSync(at("trash", "products", "new.webp"))).toBe(true);
  });
});
