import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const { readMedia, mediaBaseUrl } = vi.hoisted(() => ({
  readMedia: vi.fn(),
  mediaBaseUrl: (process.env.MEDIA_PUBLIC_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, ""),
}));
vi.mock("@/lib/media/storage", () => ({
  readMedia: (...args: unknown[]) => readMedia(...args),
  mediaUrl: (id: string) => `${mediaBaseUrl}/${id}`,
  removeMedia: vi.fn(),
}));

import {
  checkImageUrlShape,
  isAcceptableAspectRatio,
  reviewImageFolderForUser,
  validateReviewImages,
} from "@/lib/reviews/images";

const USER = "64b7f0c2a1b2c3d4e5f60719";
const id = (n = 1) => `${reviewImageFolderForUser(USER)}/00000000-0000-4000-8000-00000000000${n}.webp`;
const input = (n = 1) => ({ url: `${mediaBaseUrl}/${id(n)}`, publicId: id(n) });

describe("aspect ratio", () => {
  it("accepts 3:4 within 1% and rejects other ratios", () => {
    expect(isAcceptableAspectRatio(600, 800)).toBe(true);
    expect(isAcceptableAspectRatio(603, 800)).toBe(true);
    expect(isAcceptableAspectRatio(610, 800)).toBe(false);
    expect(isAcceptableAspectRatio(0, 800)).toBe(false);
  });
});

describe("review media ownership", () => {
  it("accepts only HTTPS URLs matching the user's media folder", () => {
    expect(checkImageUrlShape(input(), USER)).toBeNull();
    expect(checkImageUrlShape({ ...input(), url: input().url.replace("https", "http") }, USER)).not.toBeNull();
    expect(checkImageUrlShape({ ...input(), url: input().url.replace(new URL(input().url).host, "evil.test") }, USER)).not.toBeNull();
    expect(checkImageUrlShape(input(), "64b7f0c2a1b2c3d4e5f60000")).not.toBeNull();
  });

  it("requires the URL and opaque id to match", () => {
    expect(checkImageUrlShape({ ...input(), publicId: id(2) }, USER)).not.toBeNull();
    expect(checkImageUrlShape({ ...input(), url: `${input().url}?x=1` }, USER)).not.toBeNull();
  });

  it("rejects over-limit and duplicate images before reading the file", async () => {
    expect((await validateReviewImages([input(1), input(2), input(3)], USER)).ok).toBe(false);
    expect((await validateReviewImages([input(1), input(1)], USER)).ok).toBe(false);
    expect(readMedia).not.toHaveBeenCalled();
  });

  it("rejects a media object that no longer exists", async () => {
    readMedia.mockResolvedValue(null);
    expect((await validateReviewImages([input()], USER)).ok).toBe(false);
  });

  it("builds the mesh gradient preview from the stored file, not from the request (FIX-026)", async () => {
    readMedia.mockResolvedValue(
      await sharp({ create: { width: 60, height: 80, channels: 3, background: "#b91c1c" } }).webp().toBuffer(),
    );
    const result = await validateReviewImages([{ ...input(), blurDataUrl: "from-browser" } as never], USER);
    expect(result.ok && result.images[0]!.blurDataUrl).toMatch(/^data:image\/webp;base64,/);
  });
});
