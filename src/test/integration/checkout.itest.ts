import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/lib/auth/api-guard", () => ({
  requireAuthenticatedUser: async () => ({ user: { id: session.userId }, response: null }),
  requireApiUser: async () => ({
    user: { id: session.userId, _id: session.userId, role: "super_admin" },
    response: null,
  }),
}));

import { GET as readCart } from "@/app/api/v1/cart/route";
import { POST as checkout } from "@/app/api/v1/checkout/route";
import { POST as createManualOrder } from "@/app/api/v1/orders/route";
import { POST as createProductRoute } from "@/app/api/v1/products/route";
import { GET as readProduct } from "@/app/api/v1/products/[id]/route";
import { PATCH as saveShippingSettings } from "@/app/api/v1/shipping-settings/route";
import { connectToDatabase } from "@/lib/db/connect";
import { getOrCreateCart, recalculateCart } from "@/lib/cart/cart-service";
import { adjustWalletBalance } from "@/lib/wallet/wallet-service";
import { getOrderDetailForCustomer } from "@/lib/storefront/get-order-detail";
import { ActivityLog } from "@/models/ActivityLog";
import { AmazingOffer } from "@/models/AmazingOffer";
import { Cart } from "@/models/Cart";
import { Category } from "@/models/Category";
import { Coupon } from "@/models/Coupon";
import { CouponRedemption } from "@/models/CouponRedemption";
import { CouponUserUsage } from "@/models/CouponUserUsage";
import { Notification } from "@/models/Notification";
import { INCLUDE_UNREGISTERED, Order } from "@/models/Order";
import { Payment } from "@/models/Payment";
import { Product } from "@/models/Product";
import { ShippingSettings } from "@/models/ShippingSettings";
import { User } from "@/models/User";
import { Wallet } from "@/models/Wallet";
import { WalletTransaction } from "@/models/WalletTransaction";

const newId = () => new mongoose.Types.ObjectId();
const tag = `itest-checkout-${Date.now()}`;
const productIds: mongoose.Types.ObjectId[] = [];
const userIds: mongoose.Types.ObjectId[] = [];
const couponCodes: string[] = [];

const address = {
  recipientName: "تست",
  phoneNumber: "09120000000",
  province: "تهران",
  city: "تهران",
  addressLine: "آدرس آزمایشی",
  plaque: "5",
  postalCode: "1234567890",
};

async function loginNewCustomer() {
  const seq = String(userIds.length).padStart(2, "0");
  const user = await User.create({ phoneNumber: `0991${String(Date.now()).slice(-5)}${seq}` });
  userIds.push(user._id);
  session.userId = String(user._id);
  return session.userId;
}

async function makeProduct(price: number, shippingMethod?: "prepaid" | "postpaid") {
  const product = await Product.create({
    title: `فرش ${tag}`,
    slug: `${tag}-${productIds.length}`,
    category: newId(),
    status: "published",
    ...(shippingMethod ? { shippingMethod } : {}),
    variants: [{ unit: "تخته", price, stock: 50, isActive: true }],
  });
  productIds.push(product._id);
  return product;
}

async function fillCart(lines: Array<{ product: InstanceType<typeof Product>; quantity: number }>) {
  const cart = await getOrCreateCart(session.userId);
  for (const { product, quantity } of lines) {
    cart.items.push({ product: product._id, variantId: product.variants[0]._id, quantity } as never);
  }
  const totals = await recalculateCart(cart);
  await cart.save();
  return { cart, totals };
}

/** سبد همان‌طور که مشتری در مرورگر می‌بیند. */
async function viewCart() {
  return (await (await readCart()).json()).data;
}

async function submit(body: Record<string, unknown> = {}) {
  const seen = await viewCart();
  const response = await checkout(
    new Request("http://localhost/api/v1/checkout", {
      method: "POST",
      body: JSON.stringify({
        shippingAddress: address,
        paymentMethod: "online",
        expectedTotal: seen.grandTotal,
        expectedShippingMethod: seen.shipping?.method,
        ...body,
      }),
    }),
  );
  return { status: response.status, body: await response.json() };
}

/** درگاه ساختگی: هر درخواست یک Authority تازه می‌گیرد و هیچ تماس واقعی نیست. */
let authoritySeq = 0;
beforeAll(async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({ data: { code: 100, authority: `A${Date.now()}${(authoritySeq += 1)}` } }),
  );
  await connectToDatabase();
});

afterAll(async () => {
  vi.restoreAllMocks();
  if (mongoose.connection.readyState === 1) {
    await Order.deleteMany({ customer: { $in: userIds } });
    await Payment.deleteMany({ initiatedBy: { $in: userIds } });
    await Wallet.deleteMany({ user: { $in: userIds } });
    await WalletTransaction.deleteMany({ user: { $in: userIds } });
    await Notification.deleteMany({ user: { $in: userIds } });
    await ActivityLog.deleteMany({ actor: { $in: userIds } });
    await CouponRedemption.deleteMany({ user: { $in: userIds } });
    await CouponUserUsage.deleteMany({ user: { $in: userIds } });
    await Coupon.deleteMany({ code: { $in: couponCodes } });
    await Category.deleteMany({ slug: { $regex: `^${tag}` } });
    await ShippingSettings.deleteMany({});
    await Cart.deleteMany({ user: { $in: userIds } });
    await AmazingOffer.deleteMany({ productId: { $in: productIds } });
    await Product.deleteMany({ _id: { $in: productIds } });
    await User.deleteMany({ _id: { $in: userIds } });
  }
  await mongoose.disconnect();
});

describe("Mongo واقعی: قیمت شگفت‌انگیز در سفارش مشتری (FIX-005)", () => {
  async function makeOffer(product: InstanceType<typeof Product>, startsInMs: number, endsInMs: number) {
    await AmazingOffer.create({
      productId: product._id,
      variantId: product.variants[0]._id,
      discountType: "percent",
      discountValue: 30,
      startAt: new Date(Date.now() + startsInMs),
      endAt: new Date(Date.now() + endsInMs),
      isActive: true,
    });
  }

  it("مبلغ سفارش همان مبلغ سبد است", async () => {
    await loginNewCustomer();
    const product = await makeProduct(1_000_000);
    await makeOffer(product, -60_000, 3_600_000);
    const { cart } = await fillCart([{ product, quantity: 2 }]);
    expect(cart.cartTotal).toBe(1_400_000);

    const { status } = await submit();
    expect(status).toBe(201);
    const order = await Order.findOne({ customer: session.userId }, null, INCLUDE_UNREGISTERED).lean();
    expect(order!.items[0].unitPrice).toBe(700_000);
    expect(order!.subtotal).toBe(1_400_000);
  });

  it("پیشنهاد تمام‌شده قیمت سفارش را کم نمی‌کند", async () => {
    await loginNewCustomer();
    const product = await makeProduct(1_000_000);
    await makeOffer(product, -7_200_000, -3_600_000);
    await fillCart([{ product, quantity: 1 }]);

    await submit();
    const order = await Order.findOne({ customer: session.userId }, null, INCLUDE_UNREGISTERED).lean();
    expect(order!.subtotal).toBe(1_000_000);
  });

  it.each([
    { name: "زنده", from: -60_000, to: 3_600_000, price: 700_000 },
    { name: "تمام‌شده", from: -7_200_000, to: -3_600_000, price: 1_000_000 },
  ])("سفارش دستی پنل: قیمت فرم و سفارش یکی است، پیشنهاد $name (FIX-009)", async ({ from, to, price }) => {
    await loginNewCustomer();
    const product = await makeProduct(1_000_000);
    await makeOffer(product, from, to);

    const shown = await readProduct(new Request("http://localhost"), {
      params: Promise.resolve({ id: product.id }),
    });
    expect((await shown.json()).data.variants[0].finalPrice).toBe(price);

    const response = await createManualOrder(
      new Request("http://localhost/api/v1/orders", {
        method: "POST",
        body: JSON.stringify({
          customerId: session.userId,
          items: [{ productId: product.id, variantId: String(product.variants[0]._id), quantity: 2 }],
          shippingAddress: address,
          paymentMethod: "cash",
        }),
      }),
    );
    expect(response.status).toBe(201);
    const order = await Order.findOne({ customer: session.userId }, null, INCLUDE_UNREGISTERED).lean();
    expect(order!.items[0].unitPrice).toBe(price);
    expect(order!.subtotal).toBe(price * 2);
  });
});

describe("Mongo واقعی: قانون هزینه ارسال (FIX-004)", () => {
  const PREPAID_COST = 200_000;

  async function setRules(rules: {
    freeShippingEnabled: boolean;
    freeShippingThreshold: number;
    prepaidShippingCost: number | null;
  }) {
    await ShippingSettings.deleteMany({});
    const response = await saveShippingSettings(
      new Request("http://localhost/api/v1/shipping-settings", {
        method: "PATCH",
        body: JSON.stringify(rules),
      }),
    );
    expect(response.status).toBe(200);
  }

  const orderOfCustomer = () => Order.findOne({ customer: session.userId }, null, INCLUDE_UNREGISTERED).lean();

  beforeEach(async () => {
    await loginNewCustomer();
    await setRules({
      freeShippingEnabled: true,
      freeShippingThreshold: 5_000_000,
      prepaidShippingCost: PREPAID_COST,
    });
  });

  it("همه پیش‌کرایه: مبلغ ثابت فقط یک بار، حتی با چند کالا", async () => {
    await fillCart([
      { product: await makeProduct(1_000_000, "prepaid"), quantity: 2 },
      { product: await makeProduct(500_000, "prepaid"), quantity: 1 },
    ]);
    const seen = await viewCart();
    expect(seen.shipping).toMatchObject({
      method: "prepaid",
      cost: PREPAID_COST,
      isMixed: false,
      remainingToFree: 2_500_000,
    });
    expect(seen.grandTotal).toBe(2_700_000);

    expect((await submit()).status).toBe(201);
    expect(await orderOfCustomer()).toMatchObject({
      shippingMethod: "prepaid",
      shippingCost: PREPAID_COST,
      totalAmount: 2_700_000,
    });
  });

  it("همه پس‌کرایه: چیزی به مبلغ اضافه نمی‌شود", async () => {
    await fillCart([{ product: await makeProduct(1_000_000), quantity: 1 }]);
    expect((await submit()).status).toBe(201);
    expect(await orderOfCustomer()).toMatchObject({
      shippingMethod: "postpaid",
      shippingCost: 0,
      totalAmount: 1_000_000,
    });
  });

  it("سبد ترکیبی: کل سفارش پس‌کرایه است و سبد آن را اعلام می‌کند", async () => {
    await fillCart([
      { product: await makeProduct(1_000_000, "prepaid"), quantity: 1 },
      { product: await makeProduct(1_000_000, "postpaid"), quantity: 1 },
    ]);
    expect((await viewCart()).shipping).toMatchObject({ method: "postpaid", cost: 0, isMixed: true });
    expect((await submit()).status).toBe(201);
    expect(await orderOfCustomer()).toMatchObject({ shippingMethod: "postpaid", totalAmount: 2_000_000 });
  });

  it.each([
    { price: 4_999_999, method: "prepaid", cost: PREPAID_COST },
    { price: 5_000_000, method: "free", cost: 0 },
  ])("مرز ارسال رایگان: $price تومان ← $method", async ({ price, method, cost }) => {
    await fillCart([{ product: await makeProduct(price, "prepaid"), quantity: 1 }]);
    expect((await submit()).status).toBe(201);
    expect(await orderOfCustomer()).toMatchObject({
      shippingMethod: method,
      shippingCost: cost,
      totalAmount: price + cost,
    });
  });

  it("ارسال رایگان حتی با کالای پس‌کرایه؛ با کلید خاموش اعمال نمی‌شود", async () => {
    const product = await makeProduct(6_000_000, "postpaid");
    await fillCart([{ product, quantity: 1 }]);
    expect((await submit()).status).toBe(201);
    expect(await orderOfCustomer()).toMatchObject({ shippingMethod: "free", shippingCost: 0 });

    await loginNewCustomer();
    await setRules({
      freeShippingEnabled: false,
      freeShippingThreshold: 5_000_000,
      prepaidShippingCost: PREPAID_COST,
    });
    await fillCart([{ product, quantity: 1 }]);
    expect((await viewCart()).shipping).toMatchObject({ method: "postpaid", remainingToFree: null });
  });

  it("کد تخفیف مبلغ کالاها را زیر حد می‌آورد و ارسال دیگر رایگان نیست", async () => {
    const code = `IT${Date.now()}`;
    couponCodes.push(code);
    const coupon = await Coupon.create({
      code,
      discountPercentage: 10,
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    const { cart } = await fillCart([{ product: await makeProduct(5_000_000, "prepaid"), quantity: 1 }]);
    expect((await viewCart()).shipping.method).toBe("free");

    cart.appliedCoupon = { coupon: coupon._id, code };
    await cart.save();
    expect((await submit()).status).toBe(201);
    expect(await orderOfCustomer()).toMatchObject({
      shippingMethod: "prepaid",
      shippingCost: PREPAID_COST,
      totalAmount: 4_700_000,
    });
  });

  it("پرداخت با کیف پول هزینه ارسال را هم کم می‌کند", async () => {
    await adjustWalletBalance({
      userId: session.userId,
      type: "credit",
      amount: 2_000_000,
      reason: "تست",
      performedBy: session.userId,
    });
    await fillCart([{ product: await makeProduct(1_000_000, "prepaid"), quantity: 1 }]);

    const { status, body } = await submit({ paymentMethod: "online", useWallet: true });
    expect(status).toBe(201);
    expect(body.data.payment).toMatchObject({ paidFromWallet: true });
    expect((await Wallet.findOne({ user: session.userId }).lean())!.balance).toBe(800_000);
    const order = await orderOfCustomer();
    expect(order!.totalAmount).toBe(1_200_000);
    expect(await Payment.findOne({ order: order!._id }).lean()).toMatchObject({
      status: "paid",
      walletAmount: 1_200_000,
    });
  });

  it.each(["cash", "split"])(
    "سفارش «%s» از سبد مشتری ثبت نمی‌شود و سبد و موجودی می‌ماند (FIX-007)",
    async (paymentMethod) => {
      const product = await makeProduct(1_000_000);
      await fillCart([{ product, quantity: 1 }]);
      const { status, body } = await submit({ paymentMethod, prepaymentPercent: 0 });
      expect(status).toBe(422);
      expect(body.message).toContain("فقط پرداخت آنلاین");
      expect(await orderOfCustomer()).toBeNull();
      expect((await Product.findById(product._id).lean())!.variants[0].stock).toBe(50);
      expect((await viewCart()).itemCount).toBe(1);
    },
  );

  it("هزینه‌ای که مرورگر می‌فرستد نادیده گرفته می‌شود", async () => {
    await fillCart([{ product: await makeProduct(1_000_000, "prepaid"), quantity: 1 }]);
    expect((await submit({ shippingCost: 0 })).status).toBe(201);
    expect((await orderOfCustomer())!.shippingCost).toBe(PREPAID_COST);
  });

  it("اگر مبلغ بعد از دیدن سبد عوض شود، سفارش ثبت نمی‌شود و سبد می‌ماند", async () => {
    const product = await makeProduct(1_000_000, "prepaid");
    await fillCart([{ product, quantity: 1 }]);
    const seen = await viewCart();
    await setRules({
      freeShippingEnabled: false,
      freeShippingThreshold: 5_000_000,
      prepaidShippingCost: 300_000,
    });

    const { status, body } = await submit({
      expectedTotal: seen.grandTotal,
      expectedShippingMethod: seen.shipping.method,
    });
    expect(status).toBe(409);
    expect(body.success).toBe(false);
    expect(await orderOfCustomer()).toBeNull();
    expect((await Product.findById(product._id).lean())!.variants[0].stock).toBe(50);
    expect(await viewCart()).toMatchObject({ itemCount: 1, grandTotal: 1_300_000 });
  });

  it("اگر فقط روش ارسال عوض شود هم سفارش بی‌خبر ثبت نمی‌شود", async () => {
    await fillCart([{ product: await makeProduct(1_000_000), quantity: 1 }]);
    const { status } = await submit({ expectedShippingMethod: "free" });
    expect(status).toBe(409);
    expect(await orderOfCustomer()).toBeNull();
  });

  it("صفحه قدیمی که مبلغ دیده‌شده را نمی‌فرستد، سفارش نمی‌سازد", async () => {
    await fillCart([{ product: await makeProduct(1_000_000), quantity: 1 }]);
    const { status } = await submit({ expectedTotal: undefined, expectedShippingMethod: undefined });
    expect(status).toBe(409);
    expect(await orderOfCustomer()).toBeNull();
  });

  it.each([
    { name: "خالی: قانون عادی", shippingCost: null, method: "prepaid", cost: PREPAID_COST },
    { name: "عدد مدیر", shippingCost: 350_000, method: "prepaid", cost: 350_000 },
    { name: "صفر مدیر: رایگان", shippingCost: 0, method: "free", cost: 0 },
  ])("سفارش دستی پنل، $name", async ({ shippingCost, method, cost }) => {
    const product = await makeProduct(1_000_000, "prepaid");
    const response = await createManualOrder(
      new Request("http://localhost/api/v1/orders", {
        method: "POST",
        body: JSON.stringify({
          customerId: session.userId,
          items: [{ productId: product.id, variantId: String(product.variants[0]._id), quantity: 1 }],
          shippingAddress: address,
          paymentMethod: "cash",
          shippingCost,
        }),
      }),
    );
    expect(response.status).toBe(201);
    expect(await orderOfCustomer()).toMatchObject({
      shippingMethod: method,
      shippingCost: cost,
      totalAmount: 1_000_000 + cost,
    });
  });

  it("محصول پیش‌کرایه بدون «مبلغ ثابت پیش‌کرایه» ذخیره نمی‌شود", async () => {
    const category = await Category.create({ name: tag, slug: `${tag}-cat` });
    const save = async () => {
      const slug = `${tag}-guard-${productIds.length}`;
      const response = await createProductRoute(
        new Request("http://localhost/api/v1/products", {
          method: "POST",
          body: JSON.stringify({
            title: `فرش ${tag}`,
            slug,
            category: category.id,
            variants: [{ unit: "تخته", price: 1_000_000, stock: 1 }],
            shippingMethod: "prepaid",
          }),
        }),
      );
      const saved = await Product.findOne({ slug });
      if (saved) productIds.push(saved._id);
      return { response, saved };
    };

    await ShippingSettings.deleteMany({});
    const refused = await save();
    expect(refused.response.status).toBe(422);
    expect((await refused.response.json()).message).toContain("مبلغ ثابت پیش‌کرایه");
    expect(refused.saved).toBeNull();

    await setRules({ freeShippingEnabled: false, freeShippingThreshold: 0, prepaidShippingCost: 100_000 });
    const accepted = await save();
    expect(accepted.response.status).toBe(201);
    expect(accepted.saved!.shippingMethod).toBe("prepaid");
  });

  it("سفارش و محصول قدیمی بدون فیلد تازه خراب نمی‌شوند", async () => {
    const product = await makeProduct(1_000_000);
    await fillCart([{ product, quantity: 1 }]);
    await Product.collection.updateOne({ _id: product._id }, { $unset: { shippingMethod: "" } });
    expect((await viewCart()).shipping.method).toBe("postpaid");
    expect((await submit()).status).toBe(201);

    const order = await orderOfCustomer();
    // سفارش قدیمی وضعیت پرداخت سبد هم ندارد و باید دیده شود (FIX-043).
    await Order.collection.updateOne(
      { _id: order!._id },
      { $unset: { shippingMethod: "", checkoutState: "", checkoutExpiresAt: "" } },
    );
    const detail = await getOrderDetailForCustomer(String(order!._id), session.userId);
    expect(detail).toMatchObject({ shippingMethod: null, shippingCost: 0, totalAmount: 1_000_000 });
  });
});
