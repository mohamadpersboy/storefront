import { beforeEach, describe, expect, it, vi } from "vitest";

const removeManyMedia = vi.hoisted(() => vi.fn());
vi.mock("@/lib/media/storage", () => ({
  SAFE_MEDIA_ID: /^[a-z0-9-]+\/[a-f0-9-]+\.webp$/,
  removeManyMedia: (...a: unknown[]) => removeManyMedia(...a),
}));

import { keysToRelease, mediaKeyFromUrl, mediaKeysInText, releaseMedia } from "@/lib/media/cleanup";

const A = "products/00000000-0000-4000-8000-00000000000a.webp";
const B = "products/00000000-0000-4000-8000-00000000000b.webp";
const base = (process.env.MEDIA_PUBLIC_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, "");

beforeEach(() => {
  removeManyMedia.mockReset();
});

describe("mediaKeyFromUrl", () => {
  it("extracts keys only from our media host", () => {
    expect(mediaKeyFromUrl(`${base}/${A}`)).toBe(A);
    expect(mediaKeyFromUrl(`https://evil.test/${A}`)).toBeNull();
    expect(mediaKeyFromUrl(`${base}/../${A}`)).toBeNull();
    expect(mediaKeyFromUrl(`${base}/products/x.php`)).toBeNull();
    expect(mediaKeyFromUrl(null)).toBeNull();
  });
});

describe("mediaKeysInText", () => {
  it("finds all our media URLs inside HTML and ignores foreign ones", () => {
    const html = `<p><img src="${base}/${A}"><img src="https://evil.test/${B}"><img src="${base}/${B}"></p>`;
    expect(mediaKeysInText(html)).toEqual([A, B]);
    expect(mediaKeysInText("")).toEqual([]);
  });
});

describe("keysToRelease", () => {
  it("releases only keys that disappeared", () => {
    expect(keysToRelease([A, B], [B])).toEqual([A]);
    expect(keysToRelease([A], [A])).toEqual([]);
    expect(keysToRelease([A, A, null], [])).toEqual([A]);
    expect(keysToRelease(["../bad"], [])).toEqual([]);
  });
});

describe("releaseMedia", () => {
  it("does nothing for an empty list", async () => {
    await releaseMedia([]);
    expect(removeManyMedia).not.toHaveBeenCalled();
  });
  it("never throws when storage fails", async () => {
    removeManyMedia.mockImplementation(async () => { throw new Error("down"); });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await releaseMedia([A]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
