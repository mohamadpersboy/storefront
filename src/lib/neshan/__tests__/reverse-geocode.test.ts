import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  env: { NESHAN_SERVICE_API_KEY: "service.secret-test" as string | undefined },
  user: { _id: "u1" } as { _id: string } | null,
  cityFilter: null as unknown,
}));
vi.mock("@/config/env", () => ({ env: h.env }));
vi.mock("@/lib/db/connect", () => ({ connectToDatabase: vi.fn() }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireAuthenticatedUser: async () =>
    h.user ? { user: h.user, response: null } : { user: null, response: new Response(null, { status: 401 }) },
}));
const query = (rows: unknown[]) => ({ select: () => ({ lean: async () => rows }) });
vi.mock("@/models/Province", () => ({
  Province: { find: () => query([{ _id: "p1", name: "زنجان" }, { _id: "p2", name: "تهران" }]) },
}));
vi.mock("@/models/City", () => ({
  City: { find: (filter: unknown) => { h.cityFilter = filter; return query([{ name: "زنجان" }, { name: "خرم‌دره" }]); } },
}));

import { GET } from "@/app/api/v1/locations/reverse/route";
import { resetUploadLimits } from "@/lib/media/upload-limit";
import { matchLocationName } from "../reverse-geocode";

const fetchMock = vi.fn();
const call = (qs = "lat=36.66&lng=48.48") =>
  GET(new NextRequest(`http://localhost/api/v1/locations/reverse?${qs}`));
const neshan = (body: unknown, status = 200) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  fetchMock.mockReset();
  resetUploadLimits();
  h.user = { _id: "u1" };
  h.env.NESHAN_SERVICE_API_KEY = "service.secret-test";
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("GET /api/v1/locations/reverse", () => {
  it("returns names from our own list and sends the key only to Neshan", async () => {
    neshan({ status: "OK", state: "استان زنجان", city: "خرمدره", formatted_address: "زنجان، سعدي" });
    const res = await call();
    const raw = await res.text();
    expect(JSON.parse(raw).data).toEqual({ province: "زنجان", city: "خرم‌دره", addressLine: "زنجان، سعدی" });
    expect(raw).not.toContain("service.secret-test");
    expect(h.cityFilter).toEqual({ province: "p1", isActive: true });
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ "Api-Key": "service.secret-test" });
  });

  it("leaves unknown or missing names empty", async () => {
    neshan({ state: "زنجان", city: null, formatted_address: "جاده" });
    expect((await (await call()).json()).data).toEqual({ province: "زنجان", city: null, addressLine: "جاده" });
  });

  it("needs login and valid coordinates before any request", async () => {
    for (const qs of ["", "lat=&lng=48", "lat=91&lng=48", "lat=abc&lng=1"]) expect((await call(qs)).status).toBe(422);
    h.user = null;
    expect((await call()).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps missing key, Neshan errors, timeouts and empty answers", async () => {
    neshan({}, 485);
    expect((await call()).status).toBe(502);
    fetchMock.mockRejectedValue(new DOMException("x", "TimeoutError"));
    expect((await call()).status).toBe(502);
    neshan({ status: "NO_RESULT" });
    expect((await call()).status).toBe(404);
    h.env.NESHAN_SERVICE_API_KEY = undefined;
    expect((await call()).status).toBe(503);
  });

  it("limits each user to 20 requests per minute", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ state: "تهران" })));
    for (let i = 0; i < 20; i++) expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(429);
    h.user = { _id: "u2" };
    expect((await call()).status).toBe(200);
  });
});

describe("matchLocationName", () => {
  it("prefers the full name, then drops the prefix", () => {
    const options = [{ name: "بابک" }, { name: "شهر بابک" }, { name: "شهرکرد" }];
    expect(matchLocationName("شهر بابک", "شهر", options)?.name).toBe("شهر بابک");
    expect(matchLocationName("شهر شهرکرد", "شهر", options)?.name).toBe("شهرکرد");
    expect(matchLocationName("ناموجود", "شهر", options)).toBeNull();
  });
});
