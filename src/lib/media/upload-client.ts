"use client";

export interface UploadedImage {
  url: string;
  publicId: string;
  imageBlurDataUrl?: string | null;
  width: number;
  height: number;
}

export async function uploadImage(
  file: Blob,
  target: string,
  productId?: string,
): Promise<UploadedImage> {
  const form = new FormData();
  form.append("file", file, "upload.webp");
  form.append("target", target);
  if (productId) form.append("productId", productId);

  const response = await fetch("/api/v1/uploads", {
    method: "POST",
    headers: {
      "X-Upload-Target": target,
      ...(productId ? { "X-Upload-Product": productId } : {}),
    },
    body: form,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success || !body.data?.url || !body.data?.publicId) {
    const error = new Error(body?.message ?? "آپلود تصویر ناموفق بود") as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return body.data as UploadedImage;
}
