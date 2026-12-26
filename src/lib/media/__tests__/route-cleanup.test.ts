import { beforeEach, describe, expect, it, vi } from "vitest";

const removeManyMedia = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ doc: null as Record<string, unknown> | null, children: [] as Array<{ imagePublicId: string | null }>, saveFails: false, productCount: 0 }));

vi.mock("@/lib/price-history/store", () => ({ closePriceHistory: vi.fn() }));
vi.mock("@/lib/notifications/back-in-stock", () => ({
  announceBackInStock: vi.fn(),
  variantAvailability: vi.fn(),
}));
vi.mock("@/lib/db/transaction", () => ({
  runInTransaction: (fn: (session: null) => unknown) => fn(null),
}));
vi.mock("@/lib/audit/log-activity", () => ({ logActivity: vi.fn() }));
vi.mock("@/lib/db/connect", () => ({ connectToDatabase: vi.fn() }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireApiUser: async () => ({ user: { id: "a1" }, response: undefined }),
}));
vi.mock("@/lib/media/storage", () => ({
  SAFE_MEDIA_ID: /^[a-z0-9-]+\/[a-f0-9-]+\.webp$/,
  removeManyMedia: (...a: unknown[]) => removeManyMedia(...a),
}));
vi.mock("@/models/Banner", () => ({ Banner: { findById: async () => state.doc } }));
vi.mock("@/models/Brand", () => ({ Brand: { findById: async () => state.doc, findOne: async () => null } }));
vi.mock("@/models/Product", () => ({
  Product: {
    findById: () => Object.assign(Promise.resolve(state.doc), { session: async () => state.doc }),
    findOne: async () => null, updateMany: async () => ({ modifiedCount: 0 }),
    countDocuments: async () => state.productCount,
  },
}));
vi.mock("@/models/Category", () => ({
  Category: {
    findById: async () => state.doc,
    findOne: async () => null,
    find: () => ({ select: () => ({ lean: async () => state.children }) }),
    deleteMany: async () => undefined,
  },
}));

import { PATCH as bannerPATCH } from "@/app/api/v1/banners/[id]/route";
import { DELETE as brandDELETE } from "@/app/api/v1/brands/[id]/route";
import { PATCH as productPATCH } from "@/app/api/v1/products/[id]/route";
import { DELETE as categoryDELETE } from "@/app/api/v1/categories/[id]/route";

const k = (n: number) => `products/00000000-0000-4000-8000-00000000000${n}.webp`;
const kb = (n: number) => `banners/00000000-0000-4000-8000-00000000000${n}.webp`;
const base = (process.env.NEXT_PUBLIC_MEDIA_BASE_URL ?? "https://media.saghatchi.ir").replace(/\/+$/, "");
const ctx = { params: Promise.resolve({ id: "64b7f0c2a1b2c3d4e5f60718" }) };
const patch = (body: unknown) =>
  new Request("http://localhost/x", { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

function fakeDoc(fields: Record<string, unknown>) {
  const doc: Record<string, unknown> = {
    id: "d1",
    ...fields,
    save: vi.fn(async () => {
      if (state.saveFails) throw new Error("validation");
    }),
    deleteOne: vi.fn(async () => undefined),
  };
  return doc;
}

beforeEach(() => {
  removeManyMedia.mockReset();
  removeManyMedia.mockResolvedValue([]);
  state.children = [];
  state.saveFails = false;
  state.productCount = 0;
});

describe("media is released only after a successful database change", () => {
  it("banner: replaced image is removed", async () => {
    state.doc = fakeDoc({ title: "t", imageUrl: `${base}/${kb(1)}`, imagePublicId: kb(1), isActive: true });
    const res = await bannerPATCH(patch({ imageUrl: `${base}/${kb(2)}`, imagePublicId: kb(2), imageBlurDataUrl: null }), ctx);
    expect(res.status).toBe(200);
    expect(removeManyMedia).toHaveBeenCalledWith([kb(1)]);
  });

  it("banner: same image kept means nothing is removed", async () => {
    state.doc = fakeDoc({ title: "t", imageUrl: `${base}/${kb(1)}`, imagePublicId: kb(1), isActive: true });
    await bannerPATCH(patch({ title: "new" }), ctx);
    expect(removeManyMedia).not.toHaveBeenCalled();
  });

  it("product: only the dropped image is removed, kept ones stay", async () => {
    state.doc = fakeDoc({
      title: "p", slug: "p",
      images: [{ url: `${base}/${k(1)}`, publicId: k(1) }, { url: `${base}/${k(2)}`, publicId: k(2) }],
    });
    const res = await productPATCH(patch({ images: [{ url: `${base}/${k(2)}`, publicId: k(2) }] }), ctx);
    expect(res.status).toBe(200);
    expect(removeManyMedia).toHaveBeenCalledWith([k(1)]);
  });

  it("product: a failed save removes nothing", async () => {
    state.saveFails = true;
    state.doc = fakeDoc({ title: "p", slug: "p", images: [{ url: `${base}/${k(1)}`, publicId: k(1) }] });
    const res = await productPATCH(patch({ images: [] }), ctx);
    expect(res.status).toBe(400);
    expect(removeManyMedia).not.toHaveBeenCalled();
  });

  it("brand delete removes its image", async () => {
    state.doc = fakeDoc({ _id: "b1", imagePublicId: k(3) });
    const res = await brandDELETE(new Request("http://localhost/x"), ctx);
    expect(res.status).toBe(200);
    expect(removeManyMedia).toHaveBeenCalledWith([k(3)]);
  });

  it("category delete removes the parent's and the children's images", async () => {
    state.doc = fakeDoc({ _id: "c1", imagePublicId: k(4) });
    state.children = [{ imagePublicId: k(5) }, { imagePublicId: null }];
    const res = await categoryDELETE(new Request("http://localhost/x"), ctx);
    expect(res.status).toBe(200);
    expect(removeManyMedia).toHaveBeenCalledWith([k(4), k(5)]);
  });

  it("a category that still has products keeps its images", async () => {
    state.doc = fakeDoc({ _id: "c1", name: "دستباف", imagePublicId: k(4) });
    state.productCount = 2;
    const res = await categoryDELETE(new Request("http://localhost/x"), ctx);
    expect(res.status).toBe(409);
    expect(removeManyMedia).not.toHaveBeenCalled();
  });

  it("a storage failure during cleanup never fails the admin action", async () => {
    removeManyMedia.mockImplementation(async () => { throw new Error("storage down"); });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    state.doc = fakeDoc({ _id: "b1", imagePublicId: k(3) });
    const res = await brandDELETE(new Request("http://localhost/x"), ctx);
    expect(res.status).toBe(200);
  });
});
