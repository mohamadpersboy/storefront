"use client";

import { useEffect } from "react";
import { sendProductActivity } from "@/lib/storefront/product-activity";

/** بازدید را از مرورگر ثبت می‌کند، پس پیش‌بارگذاری لینک‌ها بازدید حساب نمی‌شود. */
export function ProductViewTracker({ productId }: { productId: string }) {
  useEffect(() => {
    void sendProductActivity("view", productId);
  }, [productId]);

  return null;
}
