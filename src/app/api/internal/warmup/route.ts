import { timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";
import { env } from "@/config/env";
import { connectToDatabase } from "@/lib/db/connect";

const WARMUP_PATHS = ["/", "/about", "/categories", "/faq", "/terms", "/contact"] as const;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const APP_ORIGIN = "http://127.0.0.1:3000";

function isAuthorized(header: string | null, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function isLoopbackHost(header: string | null): boolean {
  if (!header) return false;
  try {
    const url = new URL(`http://${header}`);
    return LOOPBACK_HOSTS.has(url.hostname) && (!url.port || url.port === "3000");
  } catch {
    return false;
  }
}

function hasRealHtml(html: string): boolean {
  const visible = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:nbsp|#160);/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /<!doctype html/i.test(html) && visible.length >= 40;
}

/** Internal POST-only cache warm-up. Never accepts caller-supplied paths. */
export async function POST(request: Request) {
  if (!isLoopbackHost(request.headers.get("host"))) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  if (!env.WARMUP_SECRET) {
    return Response.json({ error: "Warm-up is disabled" }, { status: 503 });
  }
  if (!isAuthorized(request.headers.get("authorization"), env.WARMUP_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await connectToDatabase();

    for (const path of WARMUP_PATHS) revalidatePath(path);

    const warmed: { path: string; bytes: number }[] = [];
    for (const path of WARMUP_PATHS) {
      const response = await fetch(new URL(path, APP_ORIGIN), {
        cache: "no-store",
        headers: { accept: "text/html" },
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
      const contentType = response.headers.get("content-type") ?? "";
      const html = await response.text();
      if (!response.ok || !contentType.includes("text/html") || !hasRealHtml(html)) {
        return Response.json({ error: "Warm-up page verification failed", path, status: response.status }, { status: 503 });
      }
      warmed.push({ path, bytes: Buffer.byteLength(html) });
    }

    return Response.json({ ok: true, warmed });
  } catch {
    return Response.json({ error: "Warm-up failed" }, { status: 503 });
  }
}
