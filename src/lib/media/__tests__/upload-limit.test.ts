import { beforeEach, describe, expect, it } from "vitest";
import { resetUploadLimits, takeUploadSlot } from "@/lib/media/upload-limit";

beforeEach(() => resetUploadLimits());

describe("takeUploadSlot", () => {
  it("allows up to the limit then blocks with a retry time", () => {
    for (let i = 0; i < 3; i++) expect(takeUploadSlot("u", 3, 1000, 100 + i).ok).toBe(true);
    const blocked = takeUploadSlot("u", 3, 1000, 500);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });
  it("frees slots after the window and isolates keys", () => {
    for (let i = 0; i < 3; i++) takeUploadSlot("u", 3, 1000, 0);
    expect(takeUploadSlot("other", 3, 1000, 10).ok).toBe(true);
    expect(takeUploadSlot("u", 3, 1000, 1500).ok).toBe(true);
  });
});
