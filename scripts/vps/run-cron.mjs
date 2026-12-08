#!/usr/bin/env node
const JOBS = {
  notifications: "/api/v1/cron/notifications",
  "topup-reconcile": "/api/v1/cron/topup-reconcile",
};

const job = process.argv[2];
if (!Object.hasOwn(JOBS, job)) {
  console.error("usage: run-cron.mjs <notifications|topup-reconcile>");
  process.exit(2);
}

const secret = process.env.CRON_SECRET;
if (!secret || secret.length < 16) {
  console.error("CRON_SECRET is missing or too short");
  process.exit(2);
}

// Runs inside the app container via `docker exec` (see cron-run.sh), so the app is on loopback.
// CRON_BASE_URL exists only so tests can point at a fake server.
const baseUrl = process.env.CRON_BASE_URL ?? "http://127.0.0.1:3000";
if (!["127.0.0.1", "localhost"].includes(new URL(baseUrl).hostname)) {
  console.error("CRON_BASE_URL must be a loopback address");
  process.exit(2);
}

try {
  const health = await fetch(`${baseUrl}/api/health`, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!health.ok) throw new Error(`app health returned HTTP ${health.status}`);

  const response = await fetch(`${baseUrl}${JOBS[job]}`, {
    method: "GET",
    headers: { authorization: `Bearer ${secret}`, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(65_000),
  });
  if (!response.ok) throw new Error(`cron returned HTTP ${response.status}`);
  console.log(`cron ${job}: HTTP ${response.status}`);
} catch (error) {
  console.error(`cron ${job} failed: ${error instanceof Error ? error.message : "request failed"}`);
  process.exit(1);
}
