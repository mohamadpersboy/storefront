"use client";

import { useRef, useState } from "react";
import { Download } from "lucide-react";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { ImportResultList } from "@/components/ui/import-result-list";
import { toPersianDigits } from "@/lib/utils/format";

interface ImportResult {
  added: number;
  /** نام برندهای فایل که از قبل ثبت شده‌اند. */
  existing: string[];
  rejectedRows: string[];
}

export function BrandsImportCard({ onImported }: { onImported: () => void }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorRows, setErrorRows] = useState<string[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setError(null);
    setErrorRows([]);
    setResult(null);

    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/v1/brands/import", { method: "POST", body: formData });
      const body = await res.json();
      if (!res.ok || !body.success) {
        setError(body.message ?? "خطا در بارگذاری فایل");
        setErrorRows(body.errors?.rows ?? []);
        return;
      }
      setResult(body.data);
      if (body.data.added > 0) onImported();
    } catch {
      setError("ارتباط با سرور برقرار نشد");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <Card>
      <CardHeader
        title="بارگذاری برندها از فایل Excel"
        description="ستون «نام برند» و «اسلاگ» لازم است؛ «وضعیت» و «نمایش در صفحه اصلی» اختیاری‌اند. برندهایی که از قبل ثبت شده‌اند تغییر نمی‌کنند. تصویر را بعداً با دکمه ویرایش اضافه کنید."
      />
      <CardContent className="flex flex-col gap-3">
        <a
          href="/samples/brands-sample.xlsx"
          download
          className="flex w-fit items-center gap-1.5 text-sm text-primary hover:underline"
        >
          <Download className="size-4" />
          دانلود فایل نمونه
        </a>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx"
          aria-label="فایل Excel برندها"
          onChange={handleFileChange}
          disabled={uploading}
          className="w-full text-sm text-foreground file:me-3 file:rounded-[var(--radius-md)] file:border-0 file:bg-primary-soft file:px-3 file:py-2 file:text-sm file:text-primary"
        />
        {uploading ? <p className="text-sm text-muted">در حال بارگذاری...</p> : null}
        {error ? (
          <div className="flex flex-col gap-2 text-sm text-danger" role="alert">
            <p>{error}</p>
            <ImportResultList title="سطرهای نادرست:" items={errorRows} danger />
          </div>
        ) : null}
        {result ? (
          <div
            className="flex flex-col gap-2 rounded-[var(--radius-md)] bg-surface-subtle p-3 text-sm"
            role="status"
          >
            <p className="text-foreground">
              {toPersianDigits(result.added)} برند تازه اضافه شد.
              {result.existing.length > 0
                ? ` ${toPersianDigits(result.existing.length)} برند از قبل بود و تغییر نکرد.`
                : ""}
            </p>
            <ImportResultList
              title="از قبل ثبت شده‌اند (نام یا اسلاگ یکسان):"
              items={result.existing}
            />
            <ImportResultList
              title={`${toPersianDigits(result.rejectedRows.length)} سطر رد شد:`}
              items={result.rejectedRows}
              danger
            />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
