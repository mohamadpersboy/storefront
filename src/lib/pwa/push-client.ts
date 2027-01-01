/** پوش نوتیفیکیشن در مرورگر: روشن، خاموش، و وصل ماندن دستگاه به کاربر فعلی. */
export type PushState =
  /** مرورگر یا سرور پوش ندارد. */
  | "unavailable"
  /** آیفون: اول باید سایت به صفحه اصلی گوشی اضافه شود. */
  | "needs-install"
  /** کاربر قبلاً اجازه نداده و فقط از تنظیمات مرورگر عوض می‌شود. */
  | "blocked"
  | "off"
  | "on";

const API = "/api/v1/push-subscriptions";
const LOGOUT_TIMEOUT_MS = 3000;

function isSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** آیپد تازه خودش را مک معرفی می‌کند؛ فرقش صفحه لمسی است. */
export function isIosDevice(nav: Pick<Navigator, "userAgent" | "maxTouchPoints">): boolean {
  return (
    /iPhone|iPad|iPod/.test(nav.userAgent) ||
    (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)
  );
}

/** کلید عمومی base64url به بایت؛ سافاری رشته را نمی‌پذیرد. */
export function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function fetchPublicKey(): Promise<string | null> {
  const res = await fetch(API, { cache: "no-store" });
  if (!res.ok) return null;
  return (await res.json()).data.publicKey;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function register(subscription: PushSubscription): Promise<boolean> {
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription),
  });
  return res.ok;
}

/**
 * وضعیت فعلی. اگر روشن باشد، دستگاه را دوباره برای کاربر فعلی ثبت می‌کند تا
 * نشانی تازه‌شده مرورگر یا ردیف پاک‌شده سرور، اعلان را بی‌خبر قطع نکند.
 */
export async function getPushState(): Promise<PushState> {
  if (!isSupported()) {
    if (!isIosDevice(navigator)) return "unavailable";
    return (await fetchPublicKey()) ? "needs-install" : "unavailable";
  }
  if (!(await fetchPublicKey())) return "unavailable";
  if (Notification.permission === "denied") return "blocked";
  const subscription = await currentSubscription();
  if (!subscription) return "off";
  return (await register(subscription)) ? "on" : "off";
}

/** فقط با لمس کاربر صدا زده شود: مرورگر اجازه را همان لحظه می‌پرسد. */
export async function enablePush(): Promise<PushState> {
  // اول اجازه: سافاری بعد از یک درخواست شبکه، لمس کاربر را دیگر معتبر نمی‌داند.
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";

  const publicKey = await fetchPublicKey();
  if (!publicKey) return "unavailable";
  // اشتراک قبلی شاید با کلید دیگری ساخته شده باشد؛ مرورگر آن را با کلید تازه نمی‌پذیرد.
  await (await currentSubscription())?.unsubscribe();
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: decodeBase64Url(publicKey),
  });
  if (await register(subscription)) return "on";
  await subscription.unsubscribe();
  throw new Error("push registration rejected");
}

export async function disablePush(): Promise<PushState> {
  const subscription = await currentSubscription();
  if (subscription) {
    const { endpoint } = subscription;
    // همین کافی است؛ اگر درخواست بعدی نرسد، سرور در اولین ارسال نشانی مرده را پاک می‌کند.
    await subscription.unsubscribe();
    await fetch(API, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    }).catch(() => undefined);
  }
  return "off";
}

/**
 * قبل از خروج از حساب: پوش کاربر قبلی روی دستگاه مشترک نماند. هرگز خطا نمی‌دهد
 * و خروج را معطل نمی‌کند.
 */
export async function disablePushBeforeLogout(): Promise<void> {
  if (!isSupported()) return;
  await Promise.race([
    disablePush().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, LOGOUT_TIMEOUT_MS)),
  ]);
}

/** بعد از ورود: اگر این دستگاه از قبل روشن است، مال همین کاربر شود. */
export async function claimPushAfterLogin(): Promise<void> {
  if (!isSupported()) return;
  try {
    const subscription = await currentSubscription();
    if (subscription) await register(subscription);
  } catch {
    // صفحه «حساب من» دوباره تلاش می‌کند.
  }
}
