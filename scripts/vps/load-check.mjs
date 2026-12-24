// GET-only load check, run inside the app container by load-check.sh. Writes nothing.
const base = process.env.LOAD_BASE_URL ?? "http://127.0.0.1:3000";
if (!["127.0.0.1", "localhost"].includes(new URL(base).hostname)) throw new Error("loopback only");
const seconds = Math.min(Number(process.argv[2]) || 15, 60);
const stages = [5, 10, 20];

const home = await (await fetch(base + "/")).text();
const product = home.match(/href="(\/products\/[^"?#]+)"/)?.[1];
const paths = ["/", "/categories", "/categories/all", "/about", ...(product ? [product] : [])];
console.log(`pages: ${paths.length} (product page ${product ? "included" : "NOT FOUND"}), ${seconds}s per stage`);

const pct = (sorted, p) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0);
let failed = false;
for (const users of stages) {
  const times = Object.fromEntries(paths.map((p) => [p, []]));
  let errors = 0;
  const end = performance.now() + seconds * 1000;
  await Promise.all(
    Array.from({ length: users }, async (_, u) => {
      for (let i = u; performance.now() < end; i++) {
        const path = paths[i % paths.length];
        const start = performance.now();
        try {
          const res = await fetch(base + path, { signal: AbortSignal.timeout(10_000) });
          await res.arrayBuffer();
          if (!res.ok) errors++;
          else times[path].push(performance.now() - start);
        } catch {
          errors++;
        }
      }
    }),
  );
  const all = Object.values(times).flat().sort((a, b) => a - b);
  const p95 = pct(all, 0.95);
  console.log(`users=${users}  req/s=${Math.round(all.length / seconds)}  p50=${pct(all, 0.5)}ms  p95=${p95}ms  p99=${pct(all, 0.99)}ms  errors=${errors}`);
  paths.forEach((p) => {
    const t = times[p].sort((a, b) => a - b);
    console.log(`    ${p === product ? "/products/…" : p}: n=${t.length} p95=${pct(t, 0.95)}ms`);
  });
  if (errors > (all.length + errors) * 0.01 || p95 > 2000) {
    failed = true;
    console.log("STOP: too many errors or too slow; the next stage was not started");
    break;
  }
}
console.log(failed ? "load-check: FAIL" : "load-check: PASS");
process.exit(failed ? 1 : 0);
