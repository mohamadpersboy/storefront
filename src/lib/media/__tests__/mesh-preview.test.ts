import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { buildMeshPreview } from "@/lib/media/mesh-preview";

async function pixel(preview: string, fx: number, fy: number) {
  const { data, info } = await sharp(Buffer.from(preview.split(",")[1], "base64"))
    .raw()
    .toBuffer({ resolveWithObject: true });
  const x = Math.min(info.width - 1, Math.floor(fx * info.width));
  const y = Math.min(info.height - 1, Math.floor(fy * info.height));
  const at = (y * info.width + x) * info.channels;
  return { r: data[at], g: data[at + 1], b: data[at + 2], width: info.width, height: info.height };
}

describe("buildMeshPreview", () => {
  it("keeps each colour of the image in its own place", async () => {
    const blue = await sharp({ create: { width: 300, height: 800, channels: 3, background: "#1d4ed8" } }).png().toBuffer();
    const image = await sharp({ create: { width: 600, height: 800, channels: 3, background: "#b91c1c" } })
      .composite([{ input: blue, left: 300, top: 0 }])
      .webp()
      .toBuffer();
    const preview = await buildMeshPreview(image);
    const left = await pixel(preview, 0.05, 0.5);
    const right = await pixel(preview, 0.95, 0.5);
    expect(left.r).toBeGreaterThan(left.b + 80);
    expect(right.b).toBeGreaterThan(right.r + 80);
  });

  it("follows the image ratio and stays small enough to live inside the page", async () => {
    const image = await sharp({
      create: { width: 900, height: 1200, channels: 3, background: "#777", noise: { type: "gaussian", mean: 128, sigma: 60 } },
    }).png().toBuffer();
    const preview = await buildMeshPreview(image);
    expect(preview).toMatch(/^data:image\/webp;base64,/);
    expect(preview.length).toBeLessThan(1000);
    const { width, height } = await pixel(preview, 0, 0);
    expect([width, height]).toEqual([24, 32]);
  });

  it("handles greyscale, transparent and very wide images", async () => {
    const grey = await sharp({ create: { width: 50, height: 50, channels: 3, background: "#888" } }).greyscale().png().toBuffer();
    const clear = await sharp({ create: { width: 50, height: 50, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).webp().toBuffer();
    const wide = await sharp({ create: { width: 2000, height: 20, channels: 3, background: "#0a0" } }).png().toBuffer();
    const g = await pixel(await buildMeshPreview(grey), 0.5, 0.5);
    expect(Math.abs(g.r - 0x88)).toBeLessThan(6);
    // شفاف = سفید، نه سیاه.
    expect((await pixel(await buildMeshPreview(clear), 0.5, 0.5)).r).toBeGreaterThan(245);
    await expect(buildMeshPreview(wide)).resolves.toMatch(/^data:/);
  });
});
