import mongoose, { Types } from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { connectToDatabase } from "@/lib/db/connect";
import { importProvincesAndCities } from "@/lib/import/import-provinces-cities";
import { validateProvinceCityRows } from "@/lib/import/validate-province-city-rows";
import {
  createCity,
  deleteCity,
  listCitiesForManagement,
  listProvincesWithCounts,
  updateCity,
} from "@/lib/locations/manage-cities";
import { Address } from "@/models/Address";
import { City } from "@/models/City";
import { Counter } from "@/models/Counter";
import { Order } from "@/models/Order";
import { Province } from "@/models/Province";

const file = (cities: [name: string, code: string][]) =>
  validateProvinceCityRows(
    cities.map(([name, code]) => ({
      Province: "قم",
      "Province Code": "25",
      City: name,
      "City Code": code,
    })),
  );

const address = (city: string, province = "قم") => ({
  user: new Types.ObjectId(),
  addressType: "home" as const,
  recipientName: "آزمون",
  phoneNumber: "09120000000",
  province,
  city,
  addressLine: "خیابان آزمون",
  postalCode: "1234567890",
});

async function setup() {
  await importProvincesAndCities(file([["قم", "1"], ["کهک", "2"]]));
  const province = await Province.findOne({ code: "25" }).orFail();
  const kahak = await City.findOne({ code: "2" }).orFail();
  return { provinceId: province.id as string, kahak };
}

async function addCity(provinceId: string, name: string) {
  const result = await createCity({ provinceId, name });
  if (!result.ok) throw new Error(result.message);
  return result.data.city;
}

beforeAll(async () => {
  await connectToDatabase();
  await Promise.all([City.init(), Province.init(), Counter.init(), Address.init(), Order.init()]);
});
beforeEach(async () => {
  await Promise.all([
    City.deleteMany({}),
    Province.deleteMany({}),
    Address.deleteMany({}),
    Order.collection.deleteMany({}),
    Counter.deleteMany({ key: "city-manual-code" }),
  ]);
});
afterAll(async () => {
  await mongoose.disconnect();
});

describe("import", () => {
  it("is transactional, sets defaults and is idempotent", async () => {
    const first = await importProvincesAndCities(file([["قم", "1"], ["کهک", "2"]]));
    expect(first).toEqual({ provincesUpserted: 1, citiesUpserted: 2, transactional: true });
    await importProvincesAndCities(file([["قم", "1"], ["کهک", "2"]]));
    expect(await City.countDocuments()).toBe(2);
    expect(await City.collection.findOne({ code: "1" })).toMatchObject({
      isActive: true,
      source: "import",
      nameLocked: false,
      createdAt: expect.any(Date),
    });
  });

  it("keeps inactive state, edited names and adopts same-name manual cities", async () => {
    const { provinceId, kahak } = await setup();
    await updateCity(kahak.id, { name: "کهک نو", isActive: false });
    const manual = await addCity(provinceId, "دستجرد");

    await importProvincesAndCities(file([["قم", "1"], ["کهک", "2"], ["دستجرد", "3"]]));

    expect(await City.countDocuments()).toBe(3);
    expect(await City.findById(kahak.id)).toMatchObject({ name: "کهک نو", isActive: false });
    expect(await City.findById(manual.id)).toMatchObject({ code: "3", source: "import" });
  });
});

describe("create", () => {
  it("generates codes, skips taken ones and rejects duplicate names", async () => {
    const { provinceId } = await setup();
    await City.create({ name: "دیگر", code: "C-0001", province: provinceId });
    const city = await addCity(provinceId, "سلفچگان");
    expect(city).toMatchObject({ code: "C-0002", source: "manual", isActive: true });
    expect(await createCity({ provinceId, name: "سلف\u200cچگان" })).toMatchObject({ status: 409 });
    expect(await createCity({ provinceId: String(new Types.ObjectId()), name: "شهر" })).toMatchObject({
      status: 404,
    });
  });
});

describe("update", () => {
  it("renames saved addresses of the same province only, and never orders", async () => {
    const { kahak } = await setup();
    await Address.create([address("کهک"), address("کهک", "مرکزی"), address("قم")]);
    await Order.collection.insertOne({ shippingAddress: { province: "قم", city: "کهک" } });

    const result = await updateCity(kahak.id, { name: "کهک نو" });

    expect(result).toMatchObject({ ok: true, data: { addressesUpdated: 1 } });
    expect(await Address.countDocuments({ province: "قم", city: "کهک نو" })).toBe(1);
    expect(await Address.countDocuments({ province: "مرکزی", city: "کهک" })).toBe(1);
    expect(await Order.collection.countDocuments({ "shippingAddress.city": "کهک" })).toBe(1);
  });

  it("rejects a name used by another city, and only toggles status when asked", async () => {
    const { provinceId, kahak } = await setup();
    expect(await updateCity(kahak.id, { name: "قم" })).toMatchObject({ status: 409 });
    await updateCity(kahak.id, { isActive: false });
    expect(await City.findById(kahak.id)).toMatchObject({ isActive: false, nameLocked: false });
    expect((await listProvincesWithCounts())[0]).toMatchObject({ activeCities: 1, inactiveCities: 1 });
    expect(await listCitiesForManagement(provinceId)).toHaveLength(2);
  });
});

describe("delete", () => {
  it("deletes only unused manual cities", async () => {
    const { provinceId, kahak } = await setup();
    expect(await deleteCity(kahak.id)).toMatchObject({ status: 409 });

    const inAddress = await addCity(provinceId, "شهر آدرس");
    await Address.create(address("شهر آدرس"));
    expect(await deleteCity(inAddress.id)).toMatchObject({ status: 409 });

    const inOrder = await addCity(provinceId, "شهر سفارش");
    await Order.collection.insertOne({ shippingAddress: { province: "قم", city: "شهر سفارش" } });
    expect(await deleteCity(inOrder.id)).toMatchObject({ status: 409 });

    const unused = await addCity(provinceId, "شهر آزاد");
    expect(await deleteCity(unused.id)).toMatchObject({ ok: true });
    expect(await City.findById(unused.id)).toBeNull();
  });
});
