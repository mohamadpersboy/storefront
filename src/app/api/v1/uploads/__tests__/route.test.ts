import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const requireApiUser = vi.hoisted(() => vi.fn());
const requireAuthenticatedUser = vi.hoisted(() => vi.fn());
const checkEligibility = vi.hoisted(() => vi.fn());
const uploadMedia = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db/connect", () => ({ connectToDatabase: vi.fn() }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiUser: (...a: unknown[]) => requireApiUser(...a),
  requireAuthenticatedUser: (...a: unknown[]) => requireAuthenticatedUser(...a),
}));
vi.mock("@/lib/reviews/service", () => ({
  checkReviewImageUploadEligibility: (...a: unknown[]) => checkEligibility(...a),
}));
vi.mock("@/lib/media/storage", () => ({
  uploadMedia: (...a: unknown[]) => uploadMedia(...a),
}));

import { POST } from "@/app/api/v1/uploads/route";
import { resetUploadLimits } from "@/lib/media/upload-limit";

const PRODUCT = "64b7f0c2a1b2c3d4e5f60718";

async function png(width = 40, height = 30) {
  return sharp({ create: { width, height, channels: 3, background: "#c33" } }).png().toBuffer();
}

function uploadRequest(opts: {
  target: string;
  file?: Buffer | null;
  fileName?: string;
  productId?: string;
  contentType?: string | null;
  formTarget?: string;
}) {
  const form = new FormData();
  form.append("target", opts.formTarget ?? opts.target);
  if (opts.productId) form.append("productId", opts.productId);
  if (opts.file !== null && opts.file !== undefined) {
    form.append("file", new Blob([new Uint8Array(opts.file)]), opts.fileName ?? "x.png");
  }
  const headers: Record<string, string> = { "x-upload-target": opts.target };
  if (opts.productId) headers["x-upload-product"] = opts.productId;
  const request = new Request("http://localhost/api/v1/uploads", { method: "POST", body: form, headers });
  if (opts.contentType === null) request.headers.delete("content-type");
  return request;
}

beforeEach(() => {
  requireApiUser.mockReset();
  requireAuthenticatedUser.mockReset();
  checkEligibility.mockReset();
  uploadMedia.mockReset();
  resetUploadLimits();
  requireApiUser.mockResolvedValue({ user: { id: "admin1" }, response: undefined });
  requireAuthenticatedUser.mockResolvedValue({ user: { id: "64B7F0C2A1B2C3D4E5F60001" }, response: undefined });
  checkEligibility.mockResolvedValue({ ok: true });
  uploadMedia.mockImplementation(async (folder: string) => ({
    publicId: `${folder}/00000000-0000-4000-8000-000000000001.webp`,
    url: `https://media.saghatchi.ir/${folder}/00000000-0000-4000-8000-000000000001.webp`,
  }));
});

describe("authorization", () => {
  it("returns the guard response when the admin permission is missing", async () => {
    requireApiUser.mockResolvedValue({ response: Response.json({ success: false }, { status: 403 }) });
    const res = await POST(uploadRequest({ target: "product-image", file: await png() }));
    expect(res.status).toBe(403);
    expect(uploadMedia).not.toHaveBeenCalled();
  });
  it("rejects unknown targets", async () => {
    const res = await POST(uploadRequest({ target: "../../etc", file: await png() }));
    expect(res.status).toBe(422);
  });
  it("rejects a form target that differs from the header target", async () => {
    const res = await POST(uploadRequest({ target: "product-image", formTarget: "bank-logo", file: await png() }));
    expect(res.status).toBe(400);
    expect(uploadMedia).not.toHaveBeenCalled();
  });
  it("blocks review uploads when the buyer is not eligible", async () => {
    checkEligibility.mockResolvedValue({ ok: false, status: 403, message: "no" });
    const res = await POST(uploadRequest({ target: "review-image", productId: PRODUCT, file: await png(600, 800) }));
    expect(res.status).toBe(403);
    expect(uploadMedia).not.toHaveBeenCalled();
  });
});

describe("file validation", () => {
  it("accepts a real image, converts to WebP and stores in the target folder", async () => {
    const res = await POST(uploadRequest({ target: "product-image", file: await png() }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.publicId).toMatch(/^products\//);
    expect(body.data.width).toBe(40);
    const stored = uploadMedia.mock.calls[0][1] as Buffer;
    expect((await sharp(stored).metadata()).format).toBe("webp");
  });

  it.each(["product-image", "banner-image", "category-image", "brand-image"])(
    "returns a mesh gradient preview for %s (FIX-026)",
    async (target) => {
      const res = await POST(uploadRequest({ target, file: await png() }));
      expect((await res.json()).data.imageBlurDataUrl).toMatch(/^data:image\/webp;base64,/);
    },
  );

  it("strips EXIF metadata", async () => {
    const withExif = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#369" } })
      .jpeg()
      .withExif({ IFD0: { Copyright: "secret-owner" } })
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined();
    const res = await POST(uploadRequest({ target: "product-image", file: withExif, fileName: "p.jpg" }));
    expect(res.status).toBe(200);
    const stored = uploadMedia.mock.calls[0][1] as Buffer;
    const meta = await sharp(stored).metadata();
    expect(meta.exif).toBeUndefined();
    expect(stored.includes(Buffer.from("secret-owner"))).toBe(false);
  });

  it("rejects a malicious non-image renamed to .png (magic bytes, not the name)", async () => {
    const php = Buffer.from("<?php system($_GET['c']); ?>");
    const res = await POST(uploadRequest({ target: "product-image", file: php, fileName: "shell.png" }));
    expect(res.status).toBe(422);
    expect(uploadMedia).not.toHaveBeenCalled();
  });

  it("rejects SVG (script-capable) and HTML payloads", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await POST(uploadRequest({ target: "product-image", file: svg, fileName: "a.svg" }))).status).toBe(422);
    expect((await POST(uploadRequest({ target: "product-image", file: Buffer.from("<html></html>"), fileName: "a.png" }))).status).toBe(422);
    expect(uploadMedia).not.toHaveBeenCalled();
  });

  it("rejects an image with a decompression-bomb pixel count", async () => {
    const bomb = await sharp({ create: { width: 9000, height: 5000, channels: 3, background: "#000" } }).png({ compressionLevel: 9 }).toBuffer();
    const res = await POST(uploadRequest({ target: "product-image", file: bomb }));
    expect(res.status).toBe(422);
    expect(uploadMedia).not.toHaveBeenCalled();
  });

  it("rejects files larger than 10 MB", async () => {
    const big = Buffer.alloc(10 * 1024 * 1024 + 10, 1);
    const res = await POST(uploadRequest({ target: "product-image", file: big }));
    expect([413]).toContain(res.status);
    expect(uploadMedia).not.toHaveBeenCalled();
  });

  it("rejects a missing file and a non-multipart body", async () => {
    expect((await POST(uploadRequest({ target: "product-image", file: null }))).status).toBe(422);
    const json = new Request("http://localhost/api/v1/uploads", {
      method: "POST",
      headers: { "x-upload-target": "product-image", "content-type": "application/json" },
      body: "{}",
    });
    expect((await POST(json)).status).toBe(415);
  });

  it("enforces the 3:4 ratio for review images", async () => {
    const res = await POST(uploadRequest({ target: "review-image", productId: PRODUCT, file: await png(800, 800) }));
    expect(res.status).toBe(422);
    const ok = await POST(uploadRequest({ target: "review-image", productId: PRODUCT, file: await png(600, 800) }));
    expect(ok.status).toBe(200);
    expect(uploadMedia.mock.calls[0][0]).toBe("reviews-64b7f0c2a1b2c3d4e5f60001");
  });
});

describe("storage failure and limits", () => {
  it("returns 503 when the media storage is unavailable", async () => {
    uploadMedia.mockImplementation(async () => {
      throw new Error("connect ETIMEDOUT");
    });
    const res = await POST(uploadRequest({ target: "product-image", file: await png() }));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain("ETIMEDOUT");
  });

  it("rate limits review uploads per user (429 with Retry-After)", async () => {
    const file = await png(600, 800);
    for (let i = 0; i < 10; i++) {
      expect((await POST(uploadRequest({ target: "review-image", productId: PRODUCT, file }))).status).toBe(200);
    }
    const res = await POST(uploadRequest({ target: "review-image", productId: PRODUCT, file }));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("rate limits admin uploads per admin", async () => {
    const file = await png();
    for (let i = 0; i < 60; i++) {
      expect((await POST(uploadRequest({ target: "product-image", file }))).status).toBe(200);
    }
    expect((await POST(uploadRequest({ target: "product-image", file }))).status).toBe(429);
  });
});
