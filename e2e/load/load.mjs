// Light, controlled load test against the REAL image (CI only; never run against Production).
// Reads the logged-in session saved by the Playwright test. GET requests only.
import autocannon from "autocannon";
import fs from "node:fs";

const OUT = process.env.E2E_OUT_DIR ?? "/tmp/e2e-out";
const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const CONNECTIONS = Number(process.env.LOAD_CONNECTIONS ?? 10);
const DURATION = Number(process.env.LOAD_SECONDS ?? 15);
const P99_MAX_MS = Number(process.env.LOAD_P99_MAX_MS ?? 2000);

const state = JSON.parse(fs.readFileSync(`${OUT}/state.json`, "utf8"));
const cookie = state.cookies.map((c) => `${c.name}=${c.value}`).join("; ");

const targets = [
  { name: "home (ISR page)", path: "/", headers: {} },
  { name: "cart API (authenticated)", path: "/api/v1/cart", headers: { cookie } },
];

let failed = false;
for (const t of targets) {
  const r = await autocannon({ url: BASE + t.path, connections: CONNECTIONS, duration: DURATION, headers: t.headers });
  const bad = r.non2xx + r.errors + r.timeouts;
  const line =
    `${t.name}: ${Math.round(r.requests.average)} req/s, latency avg ${r.latency.average} ms, ` +
    `p99 ${r.latency.p99} ms, total ${r.requests.total}, non2xx ${r.non2xx}, errors ${r.errors}, timeouts ${r.timeouts}`;
  console.log(line);
  if (bad > 0 || r.latency.p99 > P99_MAX_MS) {
    failed = true;
    console.log(`::error title=load::${line}`);
  } else {
    console.log(`::notice title=load::${line}`);
  }
}
process.exit(failed ? 1 : 0);
