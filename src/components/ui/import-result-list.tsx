import { toPersianDigits } from "@/lib/utils/format";

const MAX_LISTED = 20;

/** فهرست کوتاه نتیجه یا خطای بارگذاری فایل Excel. */
export function ImportResultList({
  title,
  items,
  danger,
}: {
  title: string;
  items: string[];
  danger?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <p className={`text-xs font-medium ${danger ? "text-danger" : "text-foreground"}`}>{title}</p>
      <ul className="flex flex-col gap-0.5 text-xs text-muted">
        {items.slice(0, MAX_LISTED).map((item) => (
          <li key={item}>{item}</li>
        ))}
        {items.length > MAX_LISTED ? (
          <li>و {toPersianDigits(items.length - MAX_LISTED)} مورد دیگر</li>
        ) : null}
      </ul>
    </div>
  );
}
