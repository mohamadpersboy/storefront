import { describe, expect, it } from "vitest";
import mongoose from "mongoose";

/**
 * Seed for the Playwright smoke test. Uses the app's real models.
 * Safety: refuses to run unless the URI is local and the DB is `carpet_e2e_test`.
 */
const uri = process.env.MONGODB_URI ?? "";
const dbName = (/\/([^/?]+)(\?|$)/.exec(uri) ?? [])[1];
const isLocal = /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(uri);

describe("E2E seed", () => {
  it("creates an admin, one category and one published product", async () => {
    expect(isLocal).toBe(true);
    expect(dbName).toBe("carpet_e2e_test");

    // Env must exist before the app modules are imported.
    const { connectToDatabase } = await import("@/lib/db/connect");
    const { Category } = await import("@/models/Category");
    const { Product } = await import("@/models/Product");
    const { User } = await import("@/models/User");
    await connectToDatabase();
    await mongoose.connection.dropDatabase();

    // The first user of an empty database becomes Super Admin; the test shopper must be a customer.
    await User.create({ phoneNumber: "09120000001", role: "super_admin" });
    const category = await Category.create({ name: "E2E Category", slug: "e2e-category" });
    const product = await Product.create({
      title: "E2E Test Rug",
      slug: "e2e-test-rug",
      category: category._id,
      status: "published",
      // Lists (favourites, homepage) hide products without an image; a local file needs no media host.
      images: [{ url: "/icons/icon-512.png", publicId: "e2e/rug" }],
      variants: [{ unit: "piece", price: 250000, stock: 10, isActive: true }],
    });
    expect(String(product.slug)).toBe("e2e-test-rug");
    await mongoose.disconnect();
  });
});
