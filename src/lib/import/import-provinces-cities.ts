import { Types, type ClientSession } from "mongoose";
import { Province } from "@/models/Province";
import { City } from "@/models/City";
import { runInTransaction } from "@/lib/db/transaction";
import { planCityWrites } from "./plan-city-writes";
import type { ValidatedImportData } from "./validate-province-city-rows";

export interface ImportSummary {
  provincesUpserted: number;
  citiesUpserted: number;
  transactional: boolean;
}

async function upsertAll(data: ValidatedImportData, session: ClientSession | null) {
  const options = { session: session ?? undefined };

  await Province.bulkWrite(
    [...data.provinces].map(([code, name]) => ({
      updateOne: { filter: { code }, update: { $set: { name } }, upsert: true },
    })),
    options,
  );

  const provinces = await Province.find({ code: { $in: [...data.provinces.keys()] } })
    .select("code")
    .session(session)
    .lean();
  const provinceIdByCode = new Map(provinces.map((p) => [p.code, String(p._id)]));

  const existing = await City.find()
    .select("code name province source nameLocked")
    .session(session)
    .lean();

  const writes = planCityWrites(
    [...data.cities].flatMap(([code, { name, provinceCode }]) => {
      const provinceId = provinceIdByCode.get(provinceCode);
      return provinceId ? [{ code, name, provinceId }] : [];
    }),
    existing.map((c) => ({
      id: String(c._id),
      code: c.code,
      name: c.name,
      provinceId: String(c.province),
      isManual: c.source === "manual",
      nameLocked: Boolean(c.nameLocked),
    })),
  );

  if (writes.length > 0) {
    await City.bulkWrite(
      writes.map((w) =>
        w.kind === "insert"
          ? {
              updateOne: {
                filter: { code: w.code },
                update: { $set: { name: w.name, province: new Types.ObjectId(w.provinceId) } },
                upsert: true,
              },
            }
          : {
              updateOne: {
                filter: { _id: new Types.ObjectId(w.id) },
                update: {
                  $set: {
                    code: w.code,
                    province: new Types.ObjectId(w.provinceId),
                    source: "import" as const,
                    ...(w.name === null ? {} : { name: w.name }),
                  },
                },
              },
            },
      ),
      options,
    );
  }

  return { provincesUpserted: data.provinces.size, citiesUpserted: writes.length };
}

/**
 * استان‌ها و شهرهای Validate‌شده را با `bulkWrite` ثبت می‌کند (کل کشور در
 * چند درخواست، نه یک درخواست به ازای هر شهر). روی Atlas/Replica Set همه یا
 * هیچ است؛ روی Mongo Standalone محلی بدون Transaction اجرا می‌شود و پاسخ
 * API این را با `transactional: false` نشان می‌دهد.
 */
export async function importProvincesAndCities(
  data: ValidatedImportData,
): Promise<ImportSummary> {
  return runInTransaction(async (session) => ({
    ...(await upsertAll(data, session)),
    transactional: session !== null,
  }));
}
