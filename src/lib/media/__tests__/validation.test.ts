import { afterEach, describe, expect, it, vi } from "vitest";
import { isMediaAssetForFolder, isMediaUrlForFolder } from "@/lib/media/validation";

const base = (process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, "");
const id = "00000000-0000-4000-8000-000000000001.webp";

describe("media upload ownership", () => {
  it("accepts only the exact URL/key pair from the requested upload folder", () => {
    expect(isMediaAssetForFolder(base + "/products/" + id, "products/" + id, "products")).toBe(true);
    expect(isMediaAssetForFolder(base + "/brands/" + id, "brands/" + id, "brands")).toBe(true);
  });

  it("rejects cross-folder keys, mismatched URLs, and non-UUID legacy keys", () => {
    expect(isMediaAssetForFolder(base + "/products/" + id, "products/" + id, "banners")).toBe(false);
    expect(isMediaAssetForFolder(base + "/brands/" + id, "products/" + id, "products")).toBe(false);
    expect(isMediaAssetForFolder("https://evil.test/products/" + id, "products/" + id, "products")).toBe(false);
    expect(isMediaAssetForFolder(base + "/products/old.jpg", "products/old.jpg", "products")).toBe(false);
  });

  it("validates URL-only assets against their dedicated folder", () => {
    expect(isMediaUrlForFolder(base + "/notifications/" + id, "notifications")).toBe(true);
    expect(isMediaUrlForFolder(base + "/products/" + id, "notifications")).toBe(false);
    expect(isMediaUrlForFolder("https://evil.test/notifications/" + id, "notifications")).toBe(false);
  });
});

// Staging keeps the same image build but sets its own media base at runtime.
describe("runtime media base on the server", () => {
  const key = "products/00000000-0000-4000-8000-000000000001.webp";

  afterEach(() => vi.unstubAllEnvs());

  it("accepts the URL that the storage adapter produced from MEDIA_PUBLIC_BASE_URL", () => {
    vi.stubEnv("MEDIA_PUBLIC_BASE_URL", "https://media.example.invalid/staging/");
    expect(isMediaAssetForFolder(`https://media.example.invalid/staging/${key}`, key, "products")).toBe(true);
  });
});
