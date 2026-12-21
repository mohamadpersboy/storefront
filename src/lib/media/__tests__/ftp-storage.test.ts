import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  clients: [] as Array<Record<string, ReturnType<typeof vi.fn>>>,
  active: 0,
  maxActive: 0,
  accessDelay: 0,
  failUpload: false,
  failAccess: false,
  failRemoveFor: new Set<string>(),
}));
const isMediaKeyReferenced = vi.hoisted(() => vi.fn(async (_id: string) => false));
const envMock = vi.hoisted(() => ({
  FTP_HOST: "ftp.example.test",
  FTP_PORT: 21,
  FTP_USER: "u",
  FTP_PASSWORD: "p",
  FTP_ROOT_DIR: "/media",
  FTP_PUBLIC_BASE_URL: "https://media.saghatchi.ir",
  FTP_SECURE: "none" as "none" | "explicit",
  FTP_TLS_REJECT_UNAUTHORIZED: "true" as "true" | "false",
}));

vi.mock("@/config/env", () => ({ env: envMock }));
vi.mock("@/lib/media/references", () => ({ isMediaKeyReferenced: (...args: unknown[]) => isMediaKeyReferenced(...(args as [string])) }));
vi.mock("basic-ftp", () => ({
  Client: class {
    ftp = { verbose: false };
    access = vi.fn(async () => {
      if (state.failAccess) throw new Error("connect failed");
      state.active += 1;
      state.maxActive = Math.max(state.maxActive, state.active);
      if (state.accessDelay) await new Promise((r) => setTimeout(r, state.accessDelay));
    });
    ensureDir = vi.fn(async () => undefined);
    uploadFrom = vi.fn(async () => {
      if (state.failUpload) throw new Error("upload failed");
    });
    rename = vi.fn(async () => undefined);
    remove = vi.fn(async (path: string) => {
      for (const bad of state.failRemoveFor) if (path.endsWith(bad)) throw new Error("550");
    });
    size = vi.fn(async () => 3);
    downloadTo = vi.fn(async () => undefined);
    close = vi.fn(() => {
      state.active = Math.max(0, state.active - 1);
    });
    constructor() {
      state.clients.push(this as unknown as Record<string, ReturnType<typeof vi.fn>>);
    }
  },
}));

import {
  ftpAccessOptions,
  mediaUrl,
  removeManyMedia,
  removeMedia,
  uploadMedia,
} from "@/lib/media/ftp-storage";

const KEY = "products/00000000-0000-4000-8000-000000000001.webp";

beforeEach(() => {
  state.clients.length = 0;
  state.active = 0;
  state.maxActive = 0;
  state.accessDelay = 0;
  state.failUpload = false;
  state.failAccess = false;
  state.failRemoveFor.clear();
  isMediaKeyReferenced.mockReset();
  isMediaKeyReferenced.mockResolvedValue(false);
  envMock.FTP_SECURE = "none";
  envMock.FTP_TLS_REJECT_UNAUTHORIZED = "true";
});

describe("uploadMedia", () => {
  it("uploads to a temporary name then renames, returns a UUID .webp key and public URL", async () => {
    const result = await uploadMedia("products", Buffer.from("x"));
    expect(result.publicId).toMatch(/^products\/[a-f0-9-]{36}\.webp$/);
    expect(result.url).toBe(mediaUrl(result.publicId));
    const client = state.clients[0];
    expect(client.ensureDir).toHaveBeenCalledWith("/media/products");
    const tmp = client.uploadFrom.mock.calls[0][1] as string;
    expect(tmp).toMatch(/\.uploading$/);
    expect(client.rename).toHaveBeenCalledWith(tmp, result.publicId.split("/")[1]);
    expect(client.close).toHaveBeenCalled();
  });

  it("removes the temporary file and rethrows when upload fails", async () => {
    state.failUpload = true;
    await expect(uploadMedia("products", Buffer.from("x"))).rejects.toThrow("upload failed");
    expect(state.clients[0].remove).toHaveBeenCalled();
    expect(state.clients[0].rename).not.toHaveBeenCalled();
    expect(state.clients[0].close).toHaveBeenCalled();
  });

  it("rejects an unsafe folder name before connecting", async () => {
    await expect(uploadMedia("../etc", Buffer.from("x"))).rejects.toThrow("Invalid media folder");
    expect(state.clients).toHaveLength(0);
  });

  it("propagates a connection failure (FTP down) and still closes", async () => {
    state.failAccess = true;
    await expect(uploadMedia("products", Buffer.from("x"))).rejects.toThrow("connect failed");
    expect(state.clients[0].close).toHaveBeenCalled();
  });
});

describe("removeMedia / removeManyMedia", () => {
  it("rejects ids that are not safe media keys (no traversal)", async () => {
    await expect(removeMedia("../../etc/passwd")).rejects.toThrow("Invalid media id");
    await expect(removeMedia("products/x.php")).rejects.toThrow("Invalid media id");
    expect(state.clients).toHaveLength(0);
  });

  it("removes one file ignoring 'not found' codes", async () => {
    await removeMedia(KEY);
    expect(state.clients[0].remove).toHaveBeenCalledWith(`/media/${KEY}`, true);
  });

  it("does not delete a key still referenced by another record", async () => {
    const other = "banners/00000000-0000-4000-8000-000000000002.webp";
    isMediaKeyReferenced.mockImplementation(async (id: string) => id === KEY);
    await removeMedia(KEY);
    expect(state.clients).toHaveLength(0);
    await removeManyMedia([KEY, other]);
    expect(state.clients).toHaveLength(1);
    expect(state.clients[0].remove).toHaveBeenCalledTimes(1);
    expect(state.clients[0].remove).toHaveBeenCalledWith(`/media/${other}`, true);
  });

  it("fails closed when the reference lookup is unavailable", async () => {
    isMediaKeyReferenced.mockRejectedValue(new Error("database unavailable"));
    await expect(removeManyMedia([KEY])).resolves.toEqual([KEY]);
    expect(state.clients).toHaveLength(0);
  });

  it("removes many files over ONE connection, dedupes, skips unsafe keys, reports failures", async () => {
    const other = "banners/00000000-0000-4000-8000-000000000002.webp";
    state.failRemoveFor.add("000000000002.webp");
    const failed = await removeManyMedia([KEY, KEY, other, "../bad"]);
    expect(state.clients).toHaveLength(1);
    expect(state.clients[0].remove).toHaveBeenCalledTimes(2);
    expect(failed).toEqual([other]);
  });

  it("returns all keys as failed when FTP is unreachable (never throws)", async () => {
    state.failAccess = true;
    await expect(removeManyMedia([KEY])).resolves.toEqual([KEY]);
  });
});

describe("TLS option", () => {
  it("uses plain FTP by default", () => {
    expect(ftpAccessOptions().secure).toBe(false);
  });
  it("uses explicit FTPS with certificate validation by default", () => {
    envMock.FTP_SECURE = "explicit";
    const options = ftpAccessOptions() as { secure: boolean; secureOptions?: { rejectUnauthorized: boolean; servername: string } };
    expect(options.secure).toBe(true);
    expect(options.secureOptions).toEqual({ servername: "ftp.example.test", rejectUnauthorized: true });
  });
  it("allows disabling certificate validation only explicitly", () => {
    envMock.FTP_SECURE = "explicit";
    envMock.FTP_TLS_REJECT_UNAUTHORIZED = "false";
    const options = ftpAccessOptions() as { secureOptions?: { rejectUnauthorized: boolean } };
    expect(options.secureOptions?.rejectUnauthorized).toBe(false);
  });
});

describe("connection cap", () => {
  it("never opens more than 4 FTP connections at once", async () => {
    state.accessDelay = 15;
    await Promise.all(Array.from({ length: 12 }, () => removeMedia(KEY)));
    expect(state.maxActive).toBeLessThanOrEqual(4);
    expect(state.clients).toHaveLength(12);
  });
});
