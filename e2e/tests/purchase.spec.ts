import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";

/**
 * Smoke: register by OTP -> login -> add to cart -> checkout -> online payment -> account/orders.
 *
 * REAL: Next.js app (the production Docker image), MongoDB replica set, auth/session, cart,
 *       order creation, payment bookkeeping and the payment callback route.
 * MOCKED (test-only preload, see support/mock-externals.cjs): sms.ir (OTP delivery) and the
 *       Zarinpal sandbox request/verify calls. Nothing here talks to a real bank or SMS provider.
 * Checkout and payment initiation use the app's own API from the logged-in browser page
 * (same origin, same cookies) instead of clicking through the cart checkout form.
 */
const OUT = process.env.E2E_OUT_DIR ?? "/tmp/e2e-out";
const PHONE = "09121112233";

function readJsonl(file: string): Record<string, unknown>[] {
  const p = `${OUT}/${file}`;
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

async function waitForOtp(phone: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const rec = readJsonl("otp.jsonl").filter((r) => r.mobile === phone).pop();
    if (rec?.code) return String(rec.code);
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("OTP was never sent to the (mocked) SMS provider");
}

const toFa = (n: number | string) => String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);

async function postJson(page: Page, url: string, body: unknown) {
  return page.evaluate(
    async ({ url, body }) => {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: r.status, json: await r.json().catch(() => null) };
    },
    { url, body },
  );
}

test("OTP register/login, add to cart, checkout, online payment, account and orders", async ({ page }) => {
  await test.step("guest adds a favourite without logging in; it survives a reload", async () => {
    await page.goto("/products/e2e-test-rug");
    await page.getByRole("button", { name: "افزودن به علاقه‌مندی‌ها" }).click();
    await page.reload();
    await expect(page.getByRole("button", { name: "حذف از علاقه‌مندی‌ها" })).toBeVisible();
    await page.goto("/favorites");
    await expect(page.getByText("E2E Test Rug")).toBeVisible();
    await expect(page.getByText("این فهرست فقط روی همین دستگاه است.")).toBeVisible();
  });

  await test.step("login page shows the phone form", async () => {
    await page.goto("/login?redirect=/account");
    await expect(page.locator("#phoneNumber")).toBeVisible();
  });

  await test.step("register/login with OTP (code read from the mocked SMS provider)", async () => {
    await page.locator("#phoneNumber").fill(PHONE);
    await page.locator('button[type="submit"]').click();
    const code = await waitForOtp(PHONE);
    await page.locator('input[placeholder="------"]').fill(code);
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole("heading", { name: "خوش آمدید" })).toBeVisible();
    await page.getByRole("button", { name: "فعلاً نه" }).click();
    await page.waitForURL("**/account");
    await expect(page.getByRole("heading", { name: "حساب من" })).toBeVisible();
  });

  await test.step("the guest favourite is now in the account and gone from the browser", async () => {
    expect(await page.evaluate(() => localStorage.getItem("sf-guest-favorites"))).toBeNull();
    await page.goto("/favorites");
    await expect(page.getByText("E2E Test Rug")).toBeVisible();
    await expect(page.getByText("این فهرست فقط روی همین دستگاه است.")).toHaveCount(0);
  });

  await test.step("wrong OTP is rejected for another session (negative check)", async () => {
    const res = await postJson(page, "/api/v1/auth/otp/verify", { phoneNumber: "09125556666", code: "000000" });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  await test.step("add the seeded product to the cart (UI)", async () => {
    await page.goto("/products/e2e-test-rug");
    await page.getByRole("button", { name: "افزودن به سبد خرید" }).click();
    await expect(page.getByText("افزوده شد")).toBeVisible();
  });

  await test.step("cart page shows the item (UI)", async () => {
    await page.goto("/cart");
    await expect(page.getByText("E2E Test Rug").first()).toBeVisible();
  });

  let orderNumber = 0;
  let totalAmount = 0;
  let authority = "";
  await test.step("checkout with online payment (real order, mocked gateway request)", async () => {
    // The customer confirms the total and shipping method the server showed in the cart.
    const cart = await page.evaluate(async () => (await (await fetch("/api/v1/cart")).json()).data);
    expect(cart.shipping.method).toBe("postpaid");
    const res = await postJson(page, "/api/v1/checkout", {
      shippingAddress: {
        recipientName: "Test User",
        phoneNumber: PHONE,
        province: "Tehran",
        city: "Tehran",
        addressLine: "Test street",
        plaque: "12",
        postalCode: "1234567890",
      },
      paymentMethod: "online",
      expectedTotal: cart.grandTotal,
      expectedShippingMethod: cart.shipping.method,
    });
    expect(res.status, JSON.stringify(res.json)).toBe(201);
    const data = (res.json as { data: { order: { orderNumber: number; totalAmount: number }; payment: { paymentUrl: string } } }).data;
    orderNumber = data.order.orderNumber;
    totalAmount = data.order.totalAmount;
    expect(totalAmount).toBe(cart.grandTotal);
    expect(data.payment.paymentUrl).toContain("/pg/StartPay/");
    authority = data.payment.paymentUrl.split("/").pop() as string;
    expect(authority).toMatch(/^[A-Za-z0-9]{10,64}$/);
  });

  await test.step("before the payment there is no order and the cart is kept (FIX-043)", async () => {
    await page.goto("/orders");
    await expect(page.getByRole("heading", { name: "سفارش‌های من" })).toBeVisible();
    await expect(page.getByText(new RegExp(`${orderNumber}|${toFa(orderNumber)}`))).toHaveCount(0);
    await page.goto("/cart");
    await expect(page.getByText("E2E Test Rug").first()).toBeVisible();
  });

  await test.step("customer returns from the gateway: callback verifies and marks the order paid", async () => {
    await page.goto(`/api/v1/payments/callback?Authority=${authority}&Status=OK`);
    await page.waitForURL(/\/payment\/result/);
    expect(page.url()).toContain("status=success");
    expect(page.url()).toContain(`orderNumber=${orderNumber}`);
    const verify = readJsonl("gateway.jsonl").filter((r) => r.op === "verify" && r.authority === authority);
    expect(verify.length).toBeGreaterThanOrEqual(1);
    // amount sent to the gateway comes from the stored payment, not from the callback URL
    expect(Number(verify[0].amount)).toBeGreaterThan(0);
  });

  await test.step("callback replay does not break anything (idempotent)", async () => {
    await page.goto(`/api/v1/payments/callback?Authority=${authority}&Status=OK`);
    await page.waitForURL(/\/payment\/result/);
    expect(page.url()).toContain("status=success");
  });

  await test.step("orders page lists the order; cart is empty (UI)", async () => {
    await page.goto("/orders");
    await expect(page.getByText(new RegExp(`${orderNumber}|${toFa(orderNumber)}`)).first()).toBeVisible();
    await page.goto("/cart");
    await expect(page.getByText("E2E Test Rug")).toHaveCount(0);
  });

  await test.step("account dashboard loads for the logged-in user (UI)", async () => {
    await page.goto("/account");
    await expect(page.getByRole("heading", { name: "حساب من" })).toBeVisible();
    await expect(page.getByText("سفارش‌های من").first()).toBeVisible();
  });

  expect(totalAmount).toBeGreaterThan(0);
  // session for the light load test that runs after this spec
  await page.context().storageState({ path: `${OUT}/state.json` });
});
