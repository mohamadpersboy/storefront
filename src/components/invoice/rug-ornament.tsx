/** نقش‌های فاکتور، الهام از حاشیه و ترنج قالی. رنگ از `currentColor` می‌آید. */

export function RugBorder({ className, id }: { className?: string; id: string }) {
  return (
    <svg className={className} width="100%" height="100%" aria-hidden="true">
      <defs>
        <pattern id={id} width="28" height="24" patternUnits="userSpaceOnUse" x="50%">
          <g fill="none" stroke="#fff" strokeWidth="1">
            <path d="M0 3.5h28M0 20.5h28" strokeOpacity=".55" />
            <path d="M14 5.5 21.5 12 14 18.5 6.5 12Z" />
            <path d="M0 8.5 4 12 0 15.5M28 8.5 24 12 28 15.5" strokeOpacity=".8" />
          </g>
          <path d="M14 8.7 17.8 12 14 15.3 10.2 12Z" fill="#fff" />
          <circle cx="0" cy="12" r="1.1" fill="#fff" />
          <circle cx="28" cy="12" r="1.1" fill="#fff" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="currentColor" />
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

type Petal = { count: number; offset?: number; points: [number, number][] };

/** هر گلبرگ: نقطه شروع و بعد دسته‌های سه‌تایی منحنی. */
const PETALS: Petal[] = [
  { count: 16, points: [[0, -60], [13, -72], [13, -84], [0, -97], [-13, -84], [-13, -72], [0, -60]] },
  { count: 16, offset: 11.25, points: [[0, -79], [4, -81], [4, -84], [0, -88], [-4, -84], [-4, -81], [0, -79]] },
  { count: 8, points: [[0, -18], [22, -30], [20, -46], [0, -57], [-20, -46], [-22, -30], [0, -18]] },
  { count: 8, points: [[0, -26], [9, -33], [9, -40], [0, -47], [-9, -40], [-9, -33], [0, -26]] },
  { count: 8, offset: 22.5, points: [[0, 0], [5, -6], [5, -10], [0, -14], [-5, -10], [-5, -6], [0, 0]] },
];

/**
 * چرخش داخل خود مختصات حساب می‌شود، نه با `transform`: کروم هنگام تکرار این
 * نقش در صفحه‌های بعدی چاپ، عنصرهای چرخانده‌شده را جا می‌انداخت.
 */
const MEDALLION_PATH = PETALS.flatMap(({ count, offset = 0, points }) =>
  Array.from({ length: count }, (_, i) => {
    const angle = ((i * 360) / count + offset) * (Math.PI / 180);
    const [start, ...curves] = points.map(([x, y]) =>
      [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)]
        .map((n) => n.toFixed(1))
        .join(" "),
    );
    return `M${start}C${curves.join(" ")}`;
  }),
).join("");

export function RugMedallion({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="-100 -100 200 200" aria-hidden="true">
      <path
        d={`${MEDALLION_PATH}M59 0A59 59 0 1 1-59 0A59 59 0 1 1 59 0M16 0A16 16 0 1 1-16 0A16 16 0 1 1 16 0`}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
    </svg>
  );
}
