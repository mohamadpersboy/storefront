import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import mongoose from "mongoose";

/**
 * Phase 6 — «فایل طلایی» Indexهای همه مدل‌ها (`docker/mongo/schema-indexes.json`).
 * از تعریف واقعی Mongoose ساخته می‌شود و منبع حقیقت برای:
 *  - Seeder داده مصنوعی (ساخت همه Collectionها و Indexها در دیتابیس آزمایشی)
 *  - اعتبارسنجی Index (`docker/mongo/check-indexes.js`) و بررسی داده تکراری پیش از Unique Index.
 * اگر مدلی عوض شد و این تست شکست خورد: `UPDATE_SCHEMA_INDEXES=1 npx vitest run src/models/__tests__/schema-indexes.test.ts`
 */
const modules = import.meta.glob("../*.ts", { eager: true });
void modules;

const GOLDEN = path.join(process.cwd(), "docker/mongo/schema-indexes.json");
const OPTION_KEYS = ["unique", "sparse", "partialFilterExpression", "expireAfterSeconds", "collation", "name"] as const;

function compute() {
  const out: Record<string, { model: string; autoIndex: boolean | null; indexes: { key: Record<string, unknown>; options: Record<string, unknown> }[] }> = {};
  for (const [modelName, model] of Object.entries(mongoose.models)) {
    const indexes = model.schema.indexes().map(([key, opts]) => {
      const options: Record<string, unknown> = {};
      for (const k of OPTION_KEYS) if ((opts as Record<string, unknown>)?.[k] !== undefined) options[k] = (opts as Record<string, unknown>)[k];
      return { key: key as Record<string, unknown>, options };
    });
    indexes.sort((a, b) => JSON.stringify(a.key).localeCompare(JSON.stringify(b.key)));
    out[model.collection.name] = {
      model: modelName,
      autoIndex: (model.schema.get("autoIndex") as boolean | undefined) ?? null,
      indexes,
    };
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

describe("docker/mongo/schema-indexes.json", () => {
  const actual = compute();

  it("1: ایندکس‌ها با تعریف مدل‌ها هم‌خوان است (Drift)", () => {
    if (process.env.UPDATE_SCHEMA_INDEXES === "1") {
      fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
      fs.writeFileSync(GOLDEN, JSON.stringify({ generatedFrom: "src/models/*.ts", collections: actual }, null, 2) + "\n");
    }
    const golden = JSON.parse(fs.readFileSync(GOLDEN, "utf8"));
    expect(golden.collections).toEqual(JSON.parse(JSON.stringify(actual)));
  });

  it("2: همه مدل‌ها ثبت شده‌اند (تعداد Collection معقول)", () => {
    expect(Object.keys(actual).length).toBeGreaterThanOrEqual(20);
  });

  it("3: WalletTransaction.idempotencyKey = Unique جزئی فقط برای String", () => {
    const wt = actual["wallettransactions"];
    const idx = wt.indexes.find((i) => JSON.stringify(i.key) === JSON.stringify({ idempotencyKey: 1 }));
    expect(idx?.options.unique).toBe(true);
    expect(idx?.options.partialFilterExpression).toEqual({ idempotencyKey: { $type: "string" } });
  });
});
