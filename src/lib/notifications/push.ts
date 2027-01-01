import { sendNotification, WebPushError } from "web-push";
import { env } from "@/config/env";
import { connectToDatabase } from "@/lib/db/connect";
import { SITE_URL } from "@/lib/seo/site";
import { PushSubscription } from "@/models/PushSubscription";

/**
 * پوش نوتیفیکیشن، کنار اعلان داخل سایت. فقط `service.ts` این‌جا را صدا می‌زند و
 * فقط برای اعلانی که همان لحظه ساخته شده است. شکست پوش هیچ کاری را متوقف نمی‌کند:
 * اعلان داخل سایت همیشه مرجع است.
 */
export interface PushMessage {
  userId: string;
  title: string;
  body: string;
  /** مسیر داخلی سایت. */
  url: string;
  /** پوش تازه با همین برچسب، جای قبلی را روی گوشی می‌گیرد. */
  tag?: string;
}

const SEND_TIMEOUT_MS = 10_000;
/** گوشی خاموش تا دو روز بعد هم پوش را می‌گیرد؛ بعد از آن خبر کهنه است. */
const TTL_SECONDS = 2 * 24 * 60 * 60;
const CONCURRENCY = 20;
const MAX_BODY_LENGTH = 300;

function getVapidDetails() {
  const publicKey = env.VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  // کلید خراب فقط پوش را خاموش می‌کند؛ نباید جلوی بالا آمدن سایت را بگیرد.
  if (!/^[\w-]{87}$/.test(publicKey) || !/^[\w-]{43}$/.test(privateKey)) return null;
  return { subject: SITE_URL, publicKey, privateKey };
}

/** کلید عمومی، یا `null` وقتی کلیدها روی سرور تنظیم نشده‌اند. */
export function getPushPublicKey(): string | null {
  return getVapidDetails()?.publicKey ?? null;
}

/** هرگز خطا پرتاب نمی‌کند. */
export async function sendPushMessages(messages: PushMessage[]): Promise<void> {
  const vapidDetails = getVapidDetails();
  if (!vapidDetails || messages.length === 0) return;

  try {
    await connectToDatabase();
    const devices = await PushSubscription.find({
      user: { $in: messages.map((m) => m.userId) },
    }).lean();
    const byUser = new Map(messages.map((m) => [m.userId, m]));

    const gone: typeof devices = [];
    const failures = new Map<string, number>();
    const queue = [...devices];
    const worker = async () => {
      for (let device = queue.pop(); device; device = queue.pop()) {
        const { title, body, url, tag } = byUser.get(String(device.user))!;
        try {
          await sendNotification(
            { endpoint: device.endpoint, keys: device.keys },
            JSON.stringify({ title, body: body.slice(0, MAX_BODY_LENGTH), url, tag }),
            { vapidDetails, TTL: TTL_SECONDS, timeout: SEND_TIMEOUT_MS },
          );
        } catch (error) {
          const status = error instanceof WebPushError ? error.statusCode : 0;
          if (status === 404 || status === 410) {
            gone.push(device);
          } else {
            // فقط سرویس و کد؛ خود نشانی دستگاه محرمانه است.
            const key = `${new URL(device.endpoint).hostname} ${status || "network"}`;
            failures.set(key, (failures.get(key) ?? 0) + 1);
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, devices.length) }, worker));

    if (gone.length > 0) {
      await PushSubscription.deleteMany({ _id: { $in: gone.map((d) => d._id) } });
    }
    if (failures.size > 0) {
      console.error("[push] failed:", Object.fromEntries(failures));
    }
  } catch (error) {
    console.error("[push] failed:", error instanceof Error ? error.name : "unknown");
  }
}
