import { describe, expect, it } from "vitest";
import { addReferencedKeys, findOrphans } from "../../../../scripts/ops/media-orphans-lib.mjs";

const k = (n: number) => `products/00000000-0000-4000-8000-00000000000${n}.webp`;
const day = 86_400_000;
const now = Date.UTC(2026, 11, 8);

describe("addReferencedKeys", () => {
  it("finds keys in nested fields, URLs and HTML", () => {
    const set = new Set<string>();
    addReferencedKeys(set, { images: [{ publicId: k(1), url: `https://media.saghatchi.ir/${k(1)}` }], content: `<img src="https://media.saghatchi.ir/${k(2)}">` });
    expect([...set].sort()).toEqual([k(1), k(2)]);
  });
});

describe("findOrphans", () => {
  it("returns only unreferenced files older than the minimum age", () => {
    const refs = new Set([k(1)]);
    const files = [
      { key: k(1), modifiedAt: new Date(now - 10 * day) },
      { key: k(2), modifiedAt: new Date(now - 10 * day) },
      { key: k(3), modifiedAt: new Date(now - 1000) },
      { key: k(4), modifiedAt: null },
      { key: "products/evil.php", modifiedAt: new Date(now - 10 * day) },
    ];
    const { orphans, skipped } = findOrphans(files, refs, { minAgeMs: day, now });
    expect(orphans).toEqual([k(2)]);
    expect(skipped).toEqual({ referenced: 1, tooNew: 1, unknownAge: 1, unsafeName: 1 });
  });
});
