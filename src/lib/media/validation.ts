const PUBLIC_MEDIA_BASE_URL = process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "";

const UUID_WEBP = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$/i;

function mediaBaseUrl(): string {
  return PUBLIC_MEDIA_BASE_URL.replace(/\/+$/, "");
}

/** A media asset must use the exact URL/key pair produced by the requested upload target. */
export function isMediaAssetForFolder(url: string, publicId: string, folder: string): boolean {
  if (!/^[a-z0-9-]+$/.test(folder)) return false;
  const parts = publicId.split("/");
  if (parts.length !== 2 || parts[0] !== folder || !UUID_WEBP.test(parts[1])) return false;
  return url === `${mediaBaseUrl()}/${publicId}`;
}

/** Validates a URL-only media field against its dedicated upload folder. */
export function isMediaUrlForFolder(url: string, folder: string): boolean {
  const prefix = `${mediaBaseUrl()}/`;
  if (!url.startsWith(prefix)) return false;
  const publicId = url.slice(prefix.length);
  return isMediaAssetForFolder(url, publicId, folder);
}
