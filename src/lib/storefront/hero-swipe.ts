/** حداقل جابه‌جایی برای این‌که کشیدن آرام، تعویض اسلاید حساب شود. */
export const SWIPE_OFFSET_PX = 40;
/** کشیدن سریع (px در ثانیه) با جابه‌جایی کمتر هم قبول است. */
export const SWIPE_VELOCITY = 300;
const FAST_SWIPE_MIN_OFFSET_PX = 15;

/** `1` = بعدی و پادساعت‌گرد؛ `-1` = قبلی و ساعت‌گرد. */
export type SlideDirection = 1 | -1;

/**
 * جهت تعویض اسلاید از روی مسیر انگشت یا ماوس (قانون مالک):
 * راست به چپ یا بالا به پایین = پادساعت‌گرد (`1`)؛
 * چپ به راست یا پایین به بالا = ساعت‌گرد (`-1`).
 * محور بزرگ‌تر تعیین‌کننده است. حرکت کوچک = `null`.
 */
export function resolveSwipeDirection(
  dx: number,
  dy: number,
  durationMs: number,
): SlideDirection | null {
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const offset = horizontal ? dx : dy;
  const distance = Math.abs(offset);
  const velocity = (distance / Math.max(durationMs, 1)) * 1000;

  const far = distance > SWIPE_OFFSET_PX;
  const fast = distance > FAST_SWIPE_MIN_OFFSET_PX && velocity > SWIPE_VELOCITY;
  if (!far && !fast) return null;

  if (horizontal) return offset < 0 ? 1 : -1;
  return offset > 0 ? 1 : -1;
}
