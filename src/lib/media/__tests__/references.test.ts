import { beforeEach, describe, expect, it, vi } from "vitest";

const collections = vi.hoisted(() => ({
  Product: { findOne: vi.fn<(filter: unknown) => Promise<unknown>>(async () => null) },
  Banner: { findOne: vi.fn<(filter: unknown) => Promise<unknown>>(async () => null) },
  Brand: { findOne: vi.fn<(filter: unknown) => Promise<unknown>>(async () => null) },
  Category: { findOne: vi.fn<(filter: unknown) => Promise<unknown>>(async () => null) },
  Review: { findOne: vi.fn<(filter: unknown) => Promise<unknown>>(async () => null) },
  Bank: { findOne: vi.fn<(filter: unknown) => Promise<unknown>>(async () => null) },
  Notification: { findOne: vi.fn<(filter: unknown) => Promise<unknown>>(async () => null) },
  AboutUs: { findOne: vi.fn<(filter: unknown) => Promise<unknown>>(async () => null) },
  Terms: { findOne: vi.fn<(filter: unknown) => Promise<unknown>>(async () => null) },
  Faq: { findOne: vi.fn<(filter: unknown) => Promise<unknown>>(async () => null) },
  SocialLinks: { findOne: vi.fn<(filter: unknown) => Promise<unknown>>(async () => null) },
}));

vi.mock("@/models/Product", () => ({ Product: { collection: collections.Product } }));
vi.mock("@/models/Banner", () => ({ Banner: { collection: collections.Banner } }));
vi.mock("@/models/Brand", () => ({ Brand: { collection: collections.Brand } }));
vi.mock("@/models/Category", () => ({ Category: { collection: collections.Category } }));
vi.mock("@/models/Review", () => ({ Review: { collection: collections.Review } }));
vi.mock("@/models/Bank", () => ({ Bank: { collection: collections.Bank } }));
vi.mock("@/models/Notification", () => ({ Notification: { collection: collections.Notification } }));
vi.mock("@/models/AboutUs", () => ({ AboutUs: { collection: collections.AboutUs } }));
vi.mock("@/models/Terms", () => ({ Terms: { collection: collections.Terms } }));
vi.mock("@/models/Faq", () => ({ Faq: { collection: collections.Faq } }));
vi.mock("@/models/SocialLinks", () => ({ SocialLinks: { collection: collections.SocialLinks } }));

import { isMediaKeyReferenced } from "@/lib/media/references";

const KEY = "products/00000000-0000-4000-8000-000000000001.webp";

beforeEach(() => {
  vi.clearAllMocks();
  for (const model of Object.values(collections)) model.findOne.mockImplementation(async () => null);
});

describe("isMediaKeyReferenced", () => {
  it("checks all media-bearing collections and returns false when no reference exists", async () => {
    await expect(isMediaKeyReferenced(KEY)).resolves.toBe(false);
    expect(collections.Product.findOne).toHaveBeenCalled();
    expect(collections.Review.findOne).toHaveBeenCalled();
    expect(collections.Bank.findOne).toHaveBeenCalled();
  });

  it("detects references embedded in rich text, including FAQ HTML", async () => {
    collections.Faq.findOne.mockImplementation(async () => ({ _id: "faq" }));
    await expect(isMediaKeyReferenced(KEY)).resolves.toBe(true);
    const query = collections.Faq.findOne.mock.calls[0][0] as { $or: Array<Record<string, unknown>> };
    expect(query.$or.some((clause) => "answer" in clause)).toBe(true);
  });

  it("fails closed for malformed media keys", async () => {
    await expect(isMediaKeyReferenced("../escape")).resolves.toBe(true);
    expect(collections.Product.findOne).not.toHaveBeenCalled();
  });

  // Review deletion is soft: the document and its keys stay in the database.
  it("ignores a soft-deleted review so its images can be removed", async () => {
    const deleted = { deletedAt: new Date() };
    collections.Review.findOne.mockImplementation(async (filter: unknown) => {
      const query = filter as { deletedAt?: null };
      return "deletedAt" in query && query.deletedAt === null ? null : deleted;
    });
    await expect(isMediaKeyReferenced(KEY)).resolves.toBe(false);
  });
});
