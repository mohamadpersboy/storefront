import { beforeEach, describe, expect, it, vi } from "vitest";

const envMock = vi.hoisted(() => ({ WARMUP_SECRET: "w".repeat(32) as string | undefined }));
const connect = vi.hoisted(() => vi.fn());
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock("@/config/env", () => ({ env: envMock }));
vi.mock("@/lib/db/connect", () => ({ connectToDatabase: (...a: unknown[]) => connect(...a) }));
vi.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));

import * as route from "@/app/api/internal/warmup/route";

const SECRET = "w".repeat(32);
const PAGE = `<!DOCTYPE html><html><body><main>${"محتوای واقعی صفحه ".repeat(10)}</main></body></html>`;
const html = (body = PAGE, status = 200, type = "text/html; charset=utf-8") =>
  new Response(body, { status, headers: { "content-type": type } });

function call(opts: { host?: string | null; auth?: string | null } = {}) {
  const headers: Record<string, string> = {};
  const host = opts.host === undefined ? "127.0.0.1:3000" : opts.host;
  if (host) headers.host = host;
  const auth = opts.auth === undefined ? `Bearer ${SECRET}` : opts.auth;
  if (auth) headers.authorization = auth;
  return route.POST(new Request("http://127.0.0.1:3000/api/internal/warmup", { method: "POST", headers }));
}

beforeEach(() => {
  envMock.WARMUP_SECRET = SECRET;
  connect.mockReset();
  connect.mockResolvedValue(undefined);
  revalidatePath.mockReset();
  vi.unstubAllGlobals();
  vi.stubGlobal("fetch", vi.fn(async () => html()));
});

describe("warm-up route access", () => {
  it("only exports POST", () => {
    expect(Object.keys(route).filter((k) => /^(GET|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(k))).toEqual([]);
    expect(typeof route.POST).toBe("function");
  });
  it("hides the route (404) for non-loopback or missing Host, before checking the secret", async () => {
    for (const host of ["shop.example.com", "evil.test:3000", "127.0.0.1:8080", null]) {
      expect((await call({ host })).status).toBe(404);
    }
    expect(connect).not.toHaveBeenCalled();
  });
  it("is disabled (503) when WARMUP_SECRET is not set", async () => {
    envMock.WARMUP_SECRET = undefined;
    expect((await call()).status).toBe(503);
  });
  it("rejects a missing, wrong, or different-length secret (401) without touching the DB", async () => {
    for (const auth of [null, "Bearer nope", `Bearer ${SECRET}x`, SECRET, `bearer ${SECRET}`]) {
      expect((await call({ auth })).status).toBe(401);
    }
    expect(connect).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("warm-up behavior", () => {
  it("warms exactly the six fixed paths and reports sizes", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.warmed.map((w: { path: string }) => w.path)).toEqual(["/", "/about", "/categories", "/faq", "/terms", "/contact"]);
    expect(revalidatePath).toHaveBeenCalledTimes(6);
    const urls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));
    expect(urls.every((u) => u.startsWith("http://127.0.0.1:3000/"))).toBe(true);
  });
  it("connects to Mongo first and returns 503 when it is not ready (no page is fetched)", async () => {
    connect.mockRejectedValue(new Error("ECONNREFUSED mongodb://user:pw@host"));
    const res = await call();
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain("mongodb://");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("fails (503) when a page is an error, a redirect, not HTML, or an empty shell", async () => {
    const cases = [html("x", 500), html("", 302), html(PAGE, 200, "application/json"), html("<!DOCTYPE html><html><body></body></html>")];
    for (const response of cases) {
      vi.stubGlobal("fetch", vi.fn(async () => response.clone()));
      const res = await call();
      expect(res.status).toBe(503);
      expect((await res.json()).path).toBe("/");
    }
  });
  it("can run twice in a row (idempotent)", async () => {
    expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(200);
  });
});
