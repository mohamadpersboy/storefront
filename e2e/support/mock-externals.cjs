/**
 * TEST-ONLY preload for the E2E server process (never part of the image).
 * Loaded with NODE_OPTIONS=--require=/mock/mock-externals.cjs
 *
 * Mocks ONLY the two paid/external services:
 *   - sms.ir OTP send  -> records the code in $E2E_OUT_DIR/otp.jsonl so the test can read it
 *   - Zarinpal sandbox request/verify -> returns success
 * Everything else (MongoDB, Next.js, auth, cart, orders, payment bookkeeping) is real.
 */
const fs = require("fs");
const OUT = process.env.E2E_OUT_DIR || "/out";
const realFetch = globalThis.fetch;
let seq = 0;
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url === "https://api.sms.ir/v1/send/verify") {
    const body = JSON.parse(init && init.body ? String(init.body) : "{}");
    const code = (body.parameters || []).find((p) => p.name === "Code");
    fs.appendFileSync(OUT + "/otp.jsonl", JSON.stringify({ mobile: body.mobile, code: code && code.value }) + "\n");
    return json({ status: 1, message: "mock", data: { messageId: 1 } });
  }
  if (url.startsWith("https://sandbox.zarinpal.com/pg/v4/payment/request.json")) {
    seq += 1;
    const authority = "A" + String(seq).padStart(35, "0");
    fs.appendFileSync(OUT + "/gateway.jsonl", JSON.stringify({ op: "request", authority }) + "\n");
    return json({ data: { code: 100, message: "Success", authority, fee_type: "Merchant", fee: 0 }, errors: [] });
  }
  if (url.startsWith("https://sandbox.zarinpal.com/pg/v4/payment/verify.json")) {
    const body = JSON.parse(init && init.body ? String(init.body) : "{}");
    fs.appendFileSync(OUT + "/gateway.jsonl", JSON.stringify({ op: "verify", authority: body.authority, amount: body.amount }) + "\n");
    return json({ data: { code: 100, message: "Verified", ref_id: 987654321, card_pan: "603799******1234", fee: 0 }, errors: [] });
  }
  return realFetch(input, init);
};
