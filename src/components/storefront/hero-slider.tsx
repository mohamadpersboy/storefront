"use client";

import { useEffect, useRef, useState, type TouchEvent } from "react";
import Link from "next/link";
import { MeshImage } from "@/components/storefront/mesh-image";
import {
  motion,
  useReducedMotion,
  type PanInfo,
  type Transition,
  type Variants,
} from "framer-motion";
import { resolveSwipeDirection, type SlideDirection } from "@/lib/storefront/hero-swipe";

export type HeroBannerSlide = {
  id: string;
  title: string | null;
  subtitle: string | null;
  ctaLabel: string | null;
  href: string;
  imageUrl: string;
  imageBlurDataUrl: string | null;
};

const AUTOPLAY_INTERVAL_MS = 5000;
/** جابه‌جایی بیشتر از این، کلیک روی اسلاید حساب نمی‌شود. */
const CLICK_TOLERANCE_PX = 6;

const MotionLink = motion.create(Link);

/**
 * اسلاید خروجی: به جلو (`direction = 1`) ۳۰ درجه پادساعت‌گرد (-۳۰) و
 * ۳۰px به چپ؛ به عقب (`direction = -1`) دقیقاً برعکس (+۳۰ درجه، ۳۰px
 * به راست). مبدأ چرخش: لبهٔ راست و ۱۰۰px **پایین‌تر از خود تصویر**.
 */
const EXIT_ROTATE_DEG = 30;
const EXIT_TRANSLATE_X_PX = 30;
const EXIT_TRANSFORM_ORIGIN = "right calc(100% + 100px)";

type SlideState = "active" | "upcoming" | "exiting" | "hidden";

/**
 * - `active`: روی همه، کامل و واضح.
 * - `exiting`: اسلاید قبلی؛ ۳۰ درجه می‌چرخد و ۳۰px در X حرکت می‌کند
 *   (به جلو: پادساعت‌گرد و به چپ؛ به عقب: برعکس) حول لبهٔ راست و
 *   ۱۰۰px پایین‌تر از تصویر، و هم‌زمان `opacity` آن به ۰ می‌رود.
 * - `upcoming`: زیر اسلاید فعال، کمی پایین‌تر، کوچک‌تر و Blur.
 * - `hidden`: نامرئی (هم‌ظاهر `upcoming` با `opacity: 0`).
 * وقتی `active` عوض می‌شود، اسلاید `upcoming` به `active` می‌رسد
 * (بالا می‌آید، بزرگ و واضح می‌شود) در حالی که اسلاید قبلی روی آن
 * فقط محو می‌شود.
 */
const slideVariants: Variants = {
  active: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1, filter: "blur(0px)" },
  exiting: (direction: SlideDirection) => ({
    x: -direction * EXIT_TRANSLATE_X_PX,
    y: 0,
    scale: 1,
    rotate: -direction * EXIT_ROTATE_DEG,
    opacity: 0,
    filter: "blur(0px)",
  }),
  upcoming: { x: 0, y: "8%", scale: 0.9, rotate: 0, opacity: 0.85, filter: "blur(8px)" },
  hidden: { x: 0, y: "8%", scale: 0.9, rotate: 0, opacity: 0, filter: "blur(8px)" },
};

const RISE_TRANSITION: Transition = {
  // بازگشت چرخش/جابه‌جایی به ۰ فوری است (اسلاید در آن لحظه
  // نامرئی/زیر اسلاید فعال است).
  rotate: { duration: 0 },
  x: { duration: 0 },
  default: { duration: 0.6, ease: [0.22, 0.61, 0.36, 1] },
  opacity: { duration: 0.4, ease: "easeOut" },
  filter: { duration: 0.5, ease: "easeOut" },
};

const FADE_OUT_TRANSITION: Transition = {
  duration: 0.5,
  ease: "easeOut",
};

const REDUCED_TRANSITION: Transition = { duration: 0.01 };

/** متن روی اسلاید: عنوان، زیرعنوان و دکمه یکی‌یکی بالا می‌آیند. */
const captionVariants: Variants = {
  active: { transition: { staggerChildren: 0.08, delayChildren: 0.25 } },
  upcoming: {},
  exiting: {},
  hidden: {},
};

const captionItemVariants: Variants = {
  active: { opacity: 1, y: 0, transition: { duration: 0.4, ease: "easeOut" } },
  upcoming: { opacity: 0, y: 14 },
  exiting: { opacity: 1, y: 0 },
  hidden: { opacity: 0, y: 14 },
};

/**
 * Hero Slider صفحه اصلی — همهٔ انیمیشن‌ها با framer-motion.
 *
 * اسلایدها `absolute` روی هم‌اند. هنگام تعویض، اسلاید بالایی با چرخش ۳۰ درجه و
 * حرکت ۳۰px (جهت‌دار) محو می‌شود و اسلاید زیرین به جای آن بالا می‌آید.
 * وضعیت هر اسلاید (`active`/`exiting`/`upcoming`/`hidden`) از
 * `index` و `exitingIndex` محاسبه و به `animate` داده می‌شود.
 *
 * Swipe افقی و عمودی فقط ژست را تشخیص می‌دهد (چیزی جابه‌جا نمی‌شود؛
 * `touch-pan-y` اسکرول عمودی صفحه را آزاد می‌گذارد). قانون جهت در
 * `resolveSwipeDirection` است. کلیک بعد از Swipe لغو می‌شود. Autoplay هر ۵ ثانیه، با هر تغییر ریست و در حین
 * ژست متوقف می‌شود. `initial={false}`: Render سرور همان حالت نهایی
 * است. `prefers-reduced-motion` رعایت می‌شود.
 *
 * داده از `banners` (Props، مدل `Banner`)؛ بدون بنر فعال `null`.
 * Mesh Blur با `placeholder="blur"` خود Next Image.
 */
export function HeroSlider({ banners }: { banners: HeroBannerSlide[] }) {
  const [index, setIndex] = useState(0);
  const [exitingIndex, setExitingIndex] = useState<number | null>(null);
  const [direction, setDirection] = useState<SlideDirection>(1);
  const [isPanning, setIsPanning] = useState(false);
  const didPanRef = useRef(false);
  const panStartedAtRef = useRef(0);
  const touchStartRef = useRef<{ x: number; y: number; at: number } | null>(null);
  const reduceMotion = useReducedMotion();

  const length = banners.length;

  useEffect(() => {
    if (length < 2 || isPanning) return;
    const timer = setInterval(() => {
      setDirection(1);
      setExitingIndex(index);
      setIndex((index + 1) % length);
    }, AUTOPLAY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [length, index, isPanning]);

  if (length === 0) return null;

  // جهت را صدازننده می‌دهد، نه فاصلهٔ دو اندیس: با دو اسلاید، «بعدی» و
  // «قبلی» یک اسلاید‌اند و جهت از روی اندیس معلوم نمی‌شود (FIX-057).
  function goTo(rawIndex: number, nextDirection: SlideDirection) {
    const nextIndex = ((rawIndex % length) + length) % length;
    if (nextIndex === index) return;
    setDirection(nextDirection);
    setExitingIndex(index);
    setIndex(nextIndex);
  }

  function finishSwipe(dx: number, dy: number, durationMs: number) {
    const swipe = resolveSwipeDirection(dx, dy, durationMs);
    if (swipe) goTo(index + swipe, swipe);
  }

  // لمس: رویداد touch، چون با شروع اسکرول عمودی مرورگر ژست pointer را
  // لغو می‌کند ولی touchend همچنان می‌رسد.
  function handleTouchStart(event: TouchEvent) {
    didPanRef.current = false;
    if (event.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, at: event.timeStamp };
    setIsPanning(true);
  }

  function handleTouchEnd(event: TouchEvent) {
    setIsPanning(false);
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    didPanRef.current = Math.max(Math.abs(dx), Math.abs(dy)) > CLICK_TOLERANCE_PX;
    finishSwipe(dx, dy, event.timeStamp - start.at);
  }

  function handleTouchCancel() {
    touchStartRef.current = null;
    setIsPanning(false);
  }

  // ماوس و قلم: ژست framer-motion. لمس بالا جدا رسیدگی می‌شود.
  function handlePanStart(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    panStartedAtRef.current = event.timeStamp;
    setIsPanning(true);
  }

  function handlePan(event: PointerEvent, info: PanInfo) {
    if (event.pointerType === "touch") return;
    if (Math.max(Math.abs(info.offset.x), Math.abs(info.offset.y)) > CLICK_TOLERANCE_PX) {
      didPanRef.current = true;
    }
  }

  function handlePanEnd(event: PointerEvent, info: PanInfo) {
    if (event.pointerType === "touch") return;
    setIsPanning(false);
    finishSwipe(info.offset.x, info.offset.y, event.timeStamp - panStartedAtRef.current);
  }

  function stateOf(slideIndex: number): SlideState {
    if (slideIndex === index) return "active";
    if (slideIndex === exitingIndex) return "exiting";
    if (length > 1 && slideIndex === (index + 1) % length) return "upcoming";
    return "hidden";
  }

  const zIndexOf: Record<SlideState, number> = {
    exiting: 3,
    active: 2,
    upcoming: 1,
    hidden: 0,
  };

  return (
    <section className="relative px-4 pt-4 tab:px-6 tab:pt-6">
      <div className="relative aspect-[16/9] w-full overflow-hidden rounded-2xl tab:aspect-[21/9]">
        <motion.div
          className="absolute inset-0 touch-pan-y"
          onPointerDownCapture={() => {
            didPanRef.current = false;
          }}
          onTouchStart={length > 1 ? handleTouchStart : undefined}
          onTouchEnd={length > 1 ? handleTouchEnd : undefined}
          onTouchCancel={length > 1 ? handleTouchCancel : undefined}
          onPanStart={length > 1 ? handlePanStart : undefined}
          onPan={length > 1 ? handlePan : undefined}
          onPanEnd={length > 1 ? handlePanEnd : undefined}
        >
          {banners.map((slide, slideIndex) => {
            const state = stateOf(slideIndex);
            const isActive = state === "active";
            const transition = reduceMotion
              ? REDUCED_TRANSITION
              : state === "exiting"
                ? FADE_OUT_TRANSITION
                : RISE_TRANSITION;

            return (
              <MotionLink
                key={slide.id}
                href={slide.href}
                aria-label={slide.title || slide.subtitle || slide.ctaLabel ? undefined : `اسلاید ${slideIndex + 1}`}
                dir="rtl"
                draggable={false}
                aria-hidden={!isActive}
                tabIndex={isActive ? 0 : -1}
                className="absolute inset-0 overflow-hidden rounded-2xl"
                variants={slideVariants}
                custom={direction}
                initial={false}
                animate={state}
                transition={transition}
                style={{
                  zIndex: zIndexOf[state],
                  transformOrigin: EXIT_TRANSFORM_ORIGIN,
                  pointerEvents: isActive ? "auto" : "none",
                }}
                onAnimationComplete={(definition) => {
                  // بعد از محو کامل، اسلاید قبلی به صف «بعدی» برمی‌گردد.
                  if (definition === "exiting") {
                    setExitingIndex((current) =>
                      current === slideIndex ? null : current,
                    );
                  }
                }}
                onClickCapture={(event) => {
                  if (didPanRef.current) {
                    event.preventDefault();
                    didPanRef.current = false;
                  }
                }}
              >
                <MeshImage
                  src={slide.imageUrl}
                  alt={slide.title ?? ""}
                  priority={slideIndex === 0}
                  draggable={false}
                  className="object-cover"
                  preview={slide.imageBlurDataUrl}
                  sizes="100vw"
                />
                {/* سایه فقط برای خوانا شدن نوشته است؛ اسلاید بدون نوشته، تصویر خالص است. */}
                {(slide.title || slide.subtitle || slide.ctaLabel) && (
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
                )}
                <motion.div
                  className="absolute inset-0 flex flex-col items-start justify-end gap-2 p-5 tab:p-8"
                  variants={captionVariants}
                >
                  {slide.title && (
                    <motion.h2
                      variants={captionItemVariants}
                      className="text-xl font-bold text-white tab:text-2xl"
                    >
                      {slide.title}
                    </motion.h2>
                  )}
                  {slide.subtitle && (
                    <motion.p
                      variants={captionItemVariants}
                      className="max-w-xs text-sm text-white/85 tab:text-base"
                    >
                      {slide.subtitle}
                    </motion.p>
                  )}
                  {slide.ctaLabel && (
                    <motion.span
                      variants={captionItemVariants}
                      className="mt-1 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[var(--sf-ink)] tab:text-sm"
                    >
                      {slide.ctaLabel}
                    </motion.span>
                  )}
                </motion.div>
              </MotionLink>
            );
          })}
        </motion.div>
      </div>

      {/* Dot Indicator — پایین و خارج از تصاویر */}
      {length > 1 && (
        <div className="mt-2 flex items-center justify-center gap-1.5 tab:mt-3">
          {banners.map((slide, slideIndex) => {
            const active = slideIndex === index;
            return (
              <motion.button
                key={slide.id}
                type="button"
                aria-label={`اسلاید ${slideIndex + 1}`}
                aria-current={active}
                onClick={() => goTo(slideIndex, slideIndex > index ? 1 : -1)}
                className="relative h-1.5 rounded-full bg-gray-300"
                initial={false}
                animate={{ width: active ? 20 : 6 }}
                transition={
                  reduceMotion
                    ? REDUCED_TRANSITION
                    : { type: "spring", stiffness: 500, damping: 35 }
                }
                whileTap={{ scale: 0.85 }}
              >
                <motion.span
                  className="absolute inset-0 rounded-full bg-[var(--color-primary)]"
                  initial={false}
                  animate={{ opacity: active ? 1 : 0 }}
                  transition={{ duration: reduceMotion ? 0.01 : 0.25 }}
                />
              </motion.button>
            );
          })}
        </div>
      )}
    </section>
  );
}
