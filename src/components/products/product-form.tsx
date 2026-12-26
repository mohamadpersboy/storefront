"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Combobox } from "@/components/ui/combobox";
import type { ItemShippingMethod } from "@/lib/shipping/quote";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ProductImageUploader,
  type ProductImage,
} from "@/components/products/product-image-uploader";
import {
  VariantEditor,
  createEmptyVariant,
  type VariantForm,
  type ColorOption,
} from "@/components/products/variant-editor";
import {
  TechnicalSpecsEditor,
  type TechSpecForm,
} from "@/components/products/technical-specs-editor";
import { slugify } from "@/lib/utils/slugify";
import type { ProductStatus } from "@/models/Product";

interface CategoryOption {
  id: string;
  name: string;
  parentId: string | null;
}

interface BrandOption {
  id: string;
  name: string;
}

export interface ProductFormInitial {
  id: string;
  title: string;
  slug: string;
  description: string;
  technicalDescription: string;
  technicalSpecifications: TechSpecForm[];
  category: string;
  /** برند — مستقل از دسته‌بندی، اختیاری (رشته خالی یعنی بدون برند). */
  brand: string;
  images: ProductImage[];
  variants: Array<
    Omit<VariantForm, "id" | "price" | "discountPercent" | "discountAmount" | "stock" | "sortOrder"> & {
      id: string;
      price: number;
      discountPercent: number;
      discountAmount: number;
      stock: number;
      sortOrder: number;
    }
  >;
  status: ProductStatus;
  seo: { title?: string; description?: string };
  /** اولویت نمایش در Storefront — عدد کوچک‌تر یعنی زودتر نمایش داده می‌شود. */
  sortOrder: number;
  shippingMethod: ItemShippingMethod;
}

const shippingMethodOptions: Array<{ value: ItemShippingMethod; label: string }> = [
  { value: "postpaid", label: "پس‌کرایه (پرداخت هنگام تحویل)" },
  { value: "prepaid", label: "پیش‌کرایه (مبلغ ثابت برای کل سفارش)" },
];

const statusOptions: Array<{ value: ProductStatus; label: string }> = [
  { value: "draft", label: "پیش‌نویس" },
  { value: "published", label: "منتشرشده" },
  { value: "archived", label: "بایگانی‌شده" },
];

export function ProductForm({
  mode,
  initial,
}: {
  mode: "create" | "edit";
  initial?: ProductFormInitial;
}) {
  const router = useRouter();

  const [title, setTitle] = useState(initial?.title ?? "");
  const [slug, setSlug] = useState(initial?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(initial));
  const [description, setDescription] = useState(initial?.description ?? "");
  const [technicalDescription, setTechnicalDescription] = useState(
    initial?.technicalDescription ?? "",
  );
  const [category, setCategory] = useState(initial?.category ?? "");
  const [brand, setBrand] = useState(initial?.brand ?? "");
  const [images, setImages] = useState<ProductImage[]>(initial?.images ?? []);
  const [variants, setVariants] = useState<VariantForm[]>(
    initial?.variants.map((v) => ({
      ...v,
      price: String(v.price),
      discountPercent: String(v.discountPercent),
      discountAmount: String(v.discountAmount),
      stock: String(v.stock),
      sortOrder: String(v.sortOrder ?? 0),
    })) ?? [createEmptyVariant()],
  );
  const [techSpecs, setTechSpecs] = useState<TechSpecForm[]>(
    initial?.technicalSpecifications ?? [],
  );
  const [status, setStatus] = useState<ProductStatus>(initial?.status ?? "draft");
  const [sortOrder, setSortOrder] = useState(initial?.sortOrder ?? 0);
  const [shippingMethod, setShippingMethod] = useState<ItemShippingMethod>(
    initial?.shippingMethod ?? "postpaid",
  );
  const [seoTitle, setSeoTitle] = useState(initial?.seo?.title ?? "");
  const [seoDescription, setSeoDescription] = useState(
    initial?.seo?.description ?? "",
  );

  const [categories, setCategories] = useState<CategoryOption[] | null>(null);
  const [brands, setBrands] = useState<BrandOption[] | null>(null);
  const [colors, setColors] = useState<ColorOption[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // موجودی هر اندازه ذخیره‌شده در لحظه باز شدن فرم؛ سرور با آن می‌فهمد مدیر عدد را عوض کرده یا نه.
  const [baseStock, setBaseStock] = useState<Record<string, number>>(() =>
    Object.fromEntries(initial?.variants.map((v) => [v.id, v.stock]) ?? []),
  );
  /** موجودی تازه انبار برای اندازه‌هایی که ذخیره‌شان به‌خاطر تعارض رد شد. */
  const [changedStock, setChangedStock] = useState<Record<string, number>>({});

  useEffect(() => {
    fetch("/api/v1/colors")
      .then((res) => res.json())
      .then((body) => {
        if (body.success) setColors(body.data);
      })
      .catch(() => setColors([]));
  }, []);

  useEffect(() => {
    fetch("/api/v1/categories")
      .then((res) => res.json())
      .then((body) => {
        if (body.success) setCategories(body.data);
      })
      .catch(() => setCategories([]));
  }, []);

  useEffect(() => {
    fetch("/api/v1/brands")
      .then((res) => res.json())
      .then((body) => {
        if (body.success) setBrands(body.data);
      })
      .catch(() => setBrands([]));
  }, []);

  function handleTitleChange(value: string) {
    setTitle(value);
    if (!slugTouched) setSlug(slugify(value));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (title.trim().length < 2) {
      setError("عنوان محصول باید حداقل ۲ حرف باشد");
      return;
    }
    if (!/^[a-z0-9-]+$/.test(slug)) {
      setError("Slug فقط می‌تواند شامل حروف انگلیسی کوچک، عدد و خط تیره باشد");
      return;
    }
    if (!category) {
      setError("انتخاب دسته‌بندی الزامی است");
      return;
    }
    if (variants.length === 0) {
      setError("حداقل یک Variant لازم است");
      return;
    }
    for (const v of variants) {
      if (!v.unit.trim()) {
        setError("واحد فروش همه Variantها باید مشخص باشد");
        return;
      }
      if (!v.price || Number(v.price) < 0) {
        setError("قیمت همه Variantها باید معتبر باشد");
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        title,
        slug,
        description,
        technicalDescription,
        technicalSpecifications: techSpecs.filter(
          (s) => s.key.trim() && s.value.trim(),
        ),
        category,
        brand: brand || null,
        images,
        variants: variants.map((v) => ({
          // شناسه اندازه ذخیره‌شده باید همراه فرم برود، وگرنه سرور آن را تازه می‌سازد.
          id: v.id in baseStock ? v.id : undefined,
          initialStock: baseStock[v.id],
          unit: v.unit,
          colorId: v.colorId || null,
          attributes: v.attributes.filter(
            (a) => a.name.trim() && a.value.trim(),
          ),
          sku: v.sku || undefined,
          price: Number(v.price) || 0,
          discountPercent: Number(v.discountPercent) || 0,
          discountAmount: Number(v.discountAmount) || 0,
          stock: Number(v.stock) || 0,
          isActive: v.isActive,
          sortOrder: Number(v.sortOrder) || 0,
        })),
        status,
        sortOrder,
        shippingMethod,
        seo: { title: seoTitle || undefined, description: seoDescription || undefined },
      };

      const url =
        mode === "create" ? "/api/v1/products" : `/api/v1/products/${initial!.id}`;
      const method = mode === "create" ? "POST" : "PATCH";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json();

      if (!res.ok || !body.success) {
        setError(body.message ?? "خطایی رخ داد");
        if (res.status === 409) {
          const changed = Object.fromEntries(
            Object.entries<string[]>(body.errors ?? {})
              .filter(([id]) => id in baseStock)
              .map(([id, [stock]]) => [id, Number(stock)]),
          );
          setBaseStock((prev) => ({ ...prev, ...changed }));
          setChangedStock(changed);
        }
        return;
      }

      router.push("/dashboard/products");
      router.refresh();
    } catch {
      setError("ارتباط با سرور برقرار نشد");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Card>
        <CardHeader title="اطلاعات اصلی" />
        <CardContent className="flex flex-col gap-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground/80">
              نام محصول
            </label>
            <Input
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="مثلاً فرش ماشینی طرح باستان ۱۲۰۰ شانه"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground/80">
              Slug
            </label>
            <Input
              dir="ltr"
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value);
                setSlugTouched(true);
              }}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground/80">
              دسته‌بندی
            </label>
            {categories === null ? (
              <Skeleton className="h-11 w-full" />
            ) : (
              <Combobox
                value={category}
                onChange={setCategory}
                placeholder="انتخاب کنید"
                options={categories.map((c) => ({
                  value: c.id,
                  label: c.parentId ? `⤷ ${c.name}` : c.name,
                }))}
              />
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground/80">
              برند (اختیاری)
            </label>
            {brands === null ? (
              <Skeleton className="h-11 w-full" />
            ) : (
              <Combobox
                value={brand}
                onChange={setBrand}
                placeholder="بدون برند"
                options={[
                  { value: "", label: "بدون برند" },
                  ...brands.map((b) => ({ value: b.id, label: b.name })),
                ]}
              />
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground/80">
              توضیحات
            </label>
            <Textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground/80">
              توضیحات فنی
            </label>
            <Textarea
              rows={3}
              value={technicalDescription}
              onChange={(e) => setTechnicalDescription(e.target.value)}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground/80">
              وضعیت
            </label>
            <Combobox
              value={status}
              onChange={(v) => setStatus(v as ProductStatus)}
              options={statusOptions.map((opt) => ({
                value: opt.value,
                label: opt.label,
              }))}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground/80">
              روش ارسال
            </label>
            <Combobox
              value={shippingMethod}
              onChange={(v) => setShippingMethod(v as ItemShippingMethod)}
              options={shippingMethodOptions}
            />
            <p className="mt-1 text-xs text-muted">
              مبلغ ثابت پیش‌کرایه در «تنظیمات ← ارسال» تعیین می‌شود.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground/80">
              اولویت نمایش در فروشگاه
            </label>
            <Input
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(Number(e.target.value) || 0)}
              className="max-w-32"
            />
            <p className="mt-1 text-xs text-muted">
              عدد کوچک‌تر زودتر در ردیف‌های صفحه اصلی (جدیدترین‌ها، پرفروش‌ترین‌ها،
              دسته‌بندی‌ها و ...) نمایش داده می‌شود.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader title="تصاویر" description="حداکثر ۱۰ تصویر، نسبت ۳:۴" />
        <CardContent>
          <ProductImageUploader images={images} onChange={setImages} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader
          title="Variantها"
          description="واحد فروش، قیمت، تخفیف و موجودی هر حالت محصول"
        />
        <CardContent>
          <VariantEditor
            variants={variants}
            onChange={setVariants}
            colors={colors}
            changedStock={changedStock}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader title="ویژگی‌های فنی" />
        <CardContent>
          <TechnicalSpecsEditor specs={techSpecs} onChange={setTechSpecs} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader title="SEO" description="اختیاری" />
        <CardContent className="flex flex-col gap-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground/80">
              عنوان SEO
            </label>
            <Input value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground/80">
              توضیحات SEO
            </label>
            <Textarea
              rows={2}
              value={seoDescription}
              onChange={(e) => setSeoDescription(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      {error ? (
        <div className="rounded-[var(--radius-md)] border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-danger">
          {error}
        </div>
      ) : null}

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() => router.push("/dashboard/products")}
        >
          انصراف
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "در حال ذخیره..." : "ذخیره"}
        </Button>
      </div>
    </form>
  );
}
