import sharp from "sharp";

/** بزرگ‌ترین ضلع پیش‌نمایش (px). مرورگر آن را بزرگ می‌کند؛ چون فقط گرادیان است، تار نمی‌شود. */
const PREVIEW_SIZE = 32;
/** تعداد لکه رنگ روی ضلع بلند. عدد بیشتر، شکل خود تصویر را لو می‌دهد. */
const GRID_SIZE = 4;
/** پهنای هر لکه نسبت به فاصله لکه‌ها. کمتر = لبه‌های دیده‌شدنی، بیشتر = یک رنگ یکدست. */
const SPREAD = 0.48;
/** میانگین‌گرفتن رنگ‌ها را کدر می‌کند؛ این مقدار جبرانش می‌کند. */
const SATURATION = 1.45;

/**
 * پیش‌نمایش mesh gradient یک تصویر: چند لکه از رنگ‌های خود تصویر، سر جای
 * خودشان، که نرم در هم محو می‌شوند. خروجی یک Data URL چندصد بایتی است و کنار
 * آدرس تصویر ذخیره می‌شود، پس همراه HTML می‌رسد و درخواست جدا ندارد.
 */
export async function buildMeshPreview(image: Buffer): Promise<string> {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error("Unreadable image");
  const longest = Math.max(width, height);
  const cols = Math.max(2, Math.round((GRID_SIZE * width) / longest));
  const rows = Math.max(2, Math.round((GRID_SIZE * height) / longest));
  const outWidth = Math.max(8, Math.round((PREVIEW_SIZE * width) / longest));
  const outHeight = Math.max(8, Math.round((PREVIEW_SIZE * height) / longest));

  const colors = await sharp(image)
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .resize(cols, rows, { fit: "fill", kernel: "cubic" })
    .modulate({ saturation: SATURATION })
    .removeAlpha()
    .raw()
    .toBuffer();

  const pixels = Buffer.alloc(outWidth * outHeight * 3);
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const gx = ((x + 0.5) / outWidth) * cols - 0.5;
      const gy = ((y + 0.5) / outHeight) * rows - 0.5;
      const sum = [0, 0, 0];
      let total = 0;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const weight = Math.exp(-((gx - col) ** 2 + (gy - row) ** 2) / (2 * SPREAD ** 2));
          total += weight;
          for (let c = 0; c < 3; c++) sum[c] += weight * colors[(row * cols + col) * 3 + c];
        }
      }
      for (let c = 0; c < 3; c++) pixels[(y * outWidth + x) * 3 + c] = Math.round(sum[c] / total);
    }
  }

  const webp = await sharp(pixels, { raw: { width: outWidth, height: outHeight, channels: 3 } })
    // کیفیت کمتر، مرز بلوک‌های WebP را در گرادیان بزرگ‌شده نشان می‌دهد.
    .webp({ quality: 100, smartSubsample: true })
    .toBuffer();
  return `data:image/webp;base64,${webp.toString("base64")}`;
}
