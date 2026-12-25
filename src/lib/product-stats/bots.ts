// «Cubot» نام یک گوشی است، نه خزنده.
const BOT_PATTERN = /(?<!cu)bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|curl|wget|python|axios|node/i;

/** خزنده و ابزار خودکار بازدید حساب نمی‌شود. بدون User-Agent هم مرورگر نیست. */
export function isBotUserAgent(userAgent: string | null): boolean {
  return !userAgent || BOT_PATTERN.test(userAgent);
}
