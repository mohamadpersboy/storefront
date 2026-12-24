import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/env", () => ({
  env: { SMS_IR_API_KEY: "x", SMS_IR_LINE_NUMBER: "1", SMS_IR_OTP_TEMPLATE_ID: "1" },
}));
vi.mock("@/lib/sms/timeout", () => ({ SMS_TIMEOUT_MS: 30 }));

import { sendBulkSms } from "@/lib/sms/send-bulk-sms";
import { sendOtpSms } from "@/lib/sms/send-otp-sms";

afterEach(() => vi.unstubAllGlobals());

describe("sms.ir timeout", () => {
  it.each([
    ["otp", () => sendOtpSms("09120000000", "123456")],
    ["bulk", () => sendBulkSms("09120000000", "text")],
  ])("%s: rejects instead of hanging when sms.ir never answers", async (_name, send) => {
    vi.stubGlobal(
      "fetch",
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    await expect(send()).rejects.toMatchObject({ name: "TimeoutError" });
  }, 2_000);
});
