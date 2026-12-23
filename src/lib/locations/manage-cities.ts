import { Types } from "mongoose";
import { Address } from "@/models/Address";
import { City, type CityDocument } from "@/models/City";
import { getNextSequence } from "@/models/Counter";
import { Order } from "@/models/Order";
import { Province } from "@/models/Province";
import { runInTransaction } from "@/lib/db/transaction";
import { cityNameKey, normalizeCityName } from "./city-name";

export type CityResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 404 | 409; message: string; field?: "name" };

const CITY_NOT_FOUND = { ok: false, status: 404, message: "شهر یافت نشد" } as const;
const DUPLICATE_NAME = {
  ok: false,
  status: 409,
  message: "شهری با این نام در این استان ثبت شده است",
  field: "name",
} as const;

const MAX_CODE_ATTEMPTS = 5;

function isDuplicateKeyError(error: unknown): boolean {
  return (error as { code?: number } | null)?.code === 11000;
}

/** مقایسه در حافظه انجام می‌شود؛ هر استان حداکثر حدود ۱۳۰ شهر دارد. */
async function hasDuplicateName(
  province: Types.ObjectId,
  name: string,
  exceptId?: Types.ObjectId,
): Promise<boolean> {
  const key = cityNameKey(name);
  const siblings = await City.find({ province }).select("name").lean();
  return siblings.some(
    (c) => String(c._id) !== String(exceptId ?? "") && cityNameKey(c.name) === key,
  );
}

/** استان‌ها همراه تعداد شهر فعال/غیرفعال (برای Dashboard). */
export async function listProvincesWithCounts() {
  const [provinces, counts] = await Promise.all([
    Province.find().sort({ name: 1 }).lean(),
    City.aggregate<{ _id: Types.ObjectId; total: number; active: number }>([
      {
        $group: {
          _id: "$province",
          total: { $sum: 1 },
          active: { $sum: { $cond: ["$isActive", 1, 0] } },
        },
      },
    ]),
  ]);
  const byProvince = new Map(counts.map((c) => [String(c._id), c]));

  return provinces.map((p) => {
    const count = byProvince.get(String(p._id));
    const active = count?.active ?? 0;
    return {
      id: String(p._id),
      name: p.name,
      code: p.code,
      activeCities: active,
      inactiveCities: (count?.total ?? 0) - active,
    };
  });
}

/** همه شهرهای یک استان، شامل غیرفعال‌ها (برای Dashboard). */
export async function listCitiesForManagement(provinceId: string) {
  const cities = await City.find({ province: provinceId }).lean();
  return cities
    .map((c) => ({
      id: String(c._id),
      name: c.name,
      code: c.code,
      isActive: c.isActive,
      isManual: c.source === "manual",
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "fa"));
}

export async function createCity(input: {
  provinceId: string;
  name: string;
}): Promise<CityResult<{ city: CityDocument; provinceName: string }>> {
  const province = await Province.findById(input.provinceId);
  if (!province) return { ok: false, status: 404, message: "استان یافت نشد" };

  const name = normalizeCityName(input.name);
  if (await hasDuplicateName(province._id, name)) return DUPLICATE_NAME;

  for (let attempt = 1; ; attempt++) {
    const sequence = await getNextSequence("city-manual-code");
    const code = `C-${String(sequence).padStart(4, "0")}`;
    try {
      const city = await City.create({
        name,
        code,
        province: province._id,
        source: "manual",
        nameLocked: true,
      });
      return { ok: true, data: { city, provinceName: province.name } };
    } catch (error) {
      // کد مشابه از فایل Excel آمده: شماره بعدی امتحان می‌شود.
      if (!isDuplicateKeyError(error) || attempt >= MAX_CODE_ATTEMPTS) throw error;
    }
  }
}

/**
 * ویرایش نام و/یا وضعیت. آدرس‌های ذخیره‌شده نام شهر را به‌صورت متن دارند،
 * پس با تغییر نام در همان Transaction به‌روز می‌شوند. سفارش‌ها Snapshot
 * هستند و هرگز تغییر نمی‌کنند.
 */
export async function updateCity(
  id: string,
  input: { name?: string; isActive?: boolean },
): Promise<
  CityResult<{ city: CityDocument; previousName: string; addressesUpdated: number }>
> {
  const current = await City.findById(id);
  if (!current) return CITY_NOT_FOUND;

  const previousName = current.name;
  const name = input.name === undefined ? previousName : normalizeCityName(input.name);
  const renamed = name !== previousName;

  if (renamed && (await hasDuplicateName(current.province, name, current._id))) {
    return DUPLICATE_NAME;
  }

  const province = renamed ? await Province.findById(current.province).lean() : null;
  const changes = {
    ...(renamed ? { name, nameLocked: true } : {}),
    ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
  };

  return runInTransaction(async (session) => {
    const city = await City.findByIdAndUpdate(
      id,
      { $set: changes },
      { returnDocument: "after", session },
    );
    if (!city) return CITY_NOT_FOUND;

    let addressesUpdated = 0;
    if (renamed && province) {
      const result = await Address.updateMany(
        { province: province.name, city: previousName },
        { $set: { city: name } },
        { session: session ?? undefined },
      );
      addressesUpdated = result.modifiedCount;
    }
    return { ok: true, data: { city, previousName, addressesUpdated } };
  });
}

/** فقط شهر دستیِ بدون استفاده حذف می‌شود؛ برای بقیه «غیرفعال‌کردن» راه درست است. */
export async function deleteCity(id: string): Promise<CityResult<{ name: string }>> {
  const city = await City.findById(id);
  if (!city) return CITY_NOT_FOUND;

  if (city.source !== "manual") {
    return {
      ok: false,
      status: 409,
      message: "شهرهای فایل Excel حذف نمی‌شوند، چون Import بعدی آن‌ها را برمی‌گرداند. آن را غیرفعال کنید.",
    };
  }

  const province = await Province.findById(city.province).lean();
  if (province) {
    const [address, order] = await Promise.all([
      Address.exists({ province: province.name, city: city.name }),
      Order.exists({
        "shippingAddress.province": province.name,
        "shippingAddress.city": city.name,
      }),
    ]);
    if (address || order) {
      return {
        ok: false,
        status: 409,
        message: "این شهر در آدرس یا سفارش مشتریان استفاده شده است. به‌جای حذف، آن را غیرفعال کنید.",
      };
    }
  }

  await city.deleteOne();
  return { ok: true, data: { name: city.name } };
}
