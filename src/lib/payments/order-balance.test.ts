import { describe, expect, it } from "vitest";
import { computeOrderBalance, receiveRejectionReason } from "./order-balance";

const order = (status: "pending" | "cancelled" | "returned" = "pending") => ({
  totalAmount: 1_000_000,
  status,
});

describe("computeOrderBalance", () => {
  it("counts an online payment, including its wallet share", () => {
    const balance = computeOrderBalance(order(), [
      { amount: 700_000, walletAmount: 300_000, status: "paid" },
    ]);
    expect(balance).toEqual({
      paidAmount: 1_000_000,
      remainingAmount: 0,
      isClosed: false,
      canReceive: false,
    });
  });

  it("shows the full amount as remaining for an unpaid online order", () => {
    const balance = computeOrderBalance(order(), [
      { amount: 1_000_000, status: "failed" },
      { amount: 1_000_000, status: "pending" },
    ]);
    expect(balance.paidAmount).toBe(0);
    expect(balance.remainingAmount).toBe(1_000_000);
    expect(balance.canReceive).toBe(true);
  });

  it("ignores returned and refunded payments", () => {
    const balance = computeOrderBalance(order(), [
      { amount: 400_000, status: "paid" },
      { amount: 300_000, status: "returned" },
      { amount: 300_000, status: "refunded" },
    ]);
    expect(balance.remainingAmount).toBe(600_000);
  });

  it("never lets a cancelled or returned order receive money", () => {
    for (const status of ["cancelled", "returned"] as const) {
      const balance = computeOrderBalance(order(status), []);
      expect(balance.canReceive).toBe(false);
      expect(balance.remainingAmount).toBe(0);
      expect(receiveRejectionReason(balance, 1)).toContain("لغو یا مرجوع");
    }
  });
});

describe("receiveRejectionReason", () => {
  const balance = computeOrderBalance(order(), [{ amount: 400_000, status: "paid" }]);

  it("accepts up to the remaining amount and rejects more", () => {
    expect(receiveRejectionReason(balance, 600_000)).toBeNull();
    expect(receiveRejectionReason(balance, 600_001)).toContain("بیشتر است");
  });

  it("rejects anything on a settled order", () => {
    const settled = computeOrderBalance(order(), [{ amount: 1_000_000, status: "paid" }]);
    expect(receiveRejectionReason(settled, 1)).toContain("کامل پرداخت شده");
  });
});
