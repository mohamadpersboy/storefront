#!/usr/bin/env node
const secret = process.env.WARMUP_SECRET;
if (!secret || secret.length < 32) {
  console.error("WARMUP_SECRET is missing or too short");
  process.exit(2);
}

const baseUrl = process.env.WARMUP_BASE_URL ?? "http://127.0.0.1:3000";
if (!["127.0.0.1", "localhost"].includes(new URL(baseUrl).hostname)) {
  console.error("WARMUP_BASE_URL must be a loopback address");
  process.exit(2);
}

try {
  const response = await fetch(`${baseUrl}/api/internal/warmup`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(120_000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true) {
    throw new Error(`warm-up returned HTTP ${response.status}`);
  }
  for (const page of result.warmed) console.log(`warm-up ${page.path}: ${page.bytes} bytes`);
} catch (error) {
  console.error(`warm-up failed: ${error instanceof Error ? error.message : "request failed"}`);
  process.exit(1);
}
