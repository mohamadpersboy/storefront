"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  FolderTree,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toPersianDigits } from "@/lib/utils/format";

export interface ApiCategory {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  isActive: boolean;
  sortOrder: number;
  imageUrl: string | null;
  imageBlurDataUrl: string | null;
  showOnHomepage: boolean;
}

/** دکمه‌های یک ردیف؛ برای دسته اصلی و زیردسته یکی است. */
function CategoryActions({
  isFirst,
  isLast,
  busy,
  onMove,
  onEdit,
  onDelete,
}: {
  isFirst: boolean;
  isLast: boolean;
  busy: boolean;
  onMove: (step: 1 | -1) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const button =
    "flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-muted hover:bg-surface-subtle disabled:opacity-30";
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={() => onMove(-1)}
        disabled={busy || isFirst}
        aria-label="جابه‌جایی به بالا"
        className={button}
      >
        <ArrowUp className="size-4" />
      </button>
      <button
        type="button"
        onClick={() => onMove(1)}
        disabled={busy || isLast}
        aria-label="جابه‌جایی به پایین"
        className={button}
      >
        <ArrowDown className="size-4" />
      </button>
      <button type="button" onClick={onEdit} aria-label="ویرایش" className={button}>
        <Pencil className="size-4" />
      </button>
      <button
        type="button"
        onClick={onDelete}
        aria-label="حذف"
        className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-danger hover:bg-red-50"
      >
        <Trash2 className="size-4" />
      </button>
    </div>
  );
}

export function CategoriesTree() {
  const router = useRouter();
  const [categories, setCategories] = useState<ApiCategory[]>([]);
  const [error, setError] = useState(false);
  const [loading, startTransition] = useTransition();
  const [reloadToken, setReloadToken] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<ApiCategory | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    startTransition(async () => {
      try {
        const res = await fetch("/api/v1/categories");
        const body = await res.json();
        if (!res.ok || !body.success) throw new Error(body.message);
        if (cancelled) return;
        setCategories(body.data);
        setExpanded(
          new Set(
            (body.data as ApiCategory[])
              .filter((c) => !c.parentId)
              .map((c) => c.id),
          ),
        );
        setError(false);
      } catch {
        if (!cancelled) setError(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const topLevel = categories.filter((c) => !c.parentId);
  const childrenOf = (id: string) => categories.filter((c) => c.parentId === id);

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** جابه‌جایی فقط بین دسته‌های هم‌والد. */
  async function move(siblings: ApiCategory[], index: number, step: 1 | -1) {
    const categoryIds = siblings.map((c) => c.id);
    [categoryIds[index], categoryIds[index + step]] = [categoryIds[index + step], categoryIds[index]];
    setMoving(true);
    setMoveError(null);
    try {
      const res = await fetch("/api/v1/categories", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parentId: siblings[index].parentId, categoryIds }),
      });
      const body = await res.json();
      if (!res.ok || !body.success) {
        setMoveError(body.message ?? "ترتیب ذخیره نشد");
        return;
      }
      setCategories(body.data);
    } catch {
      setMoveError("ارتباط با سرور برقرار نشد");
    } finally {
      setMoving(false);
    }
  }

  async function handleDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/categories/${pendingDelete.id}`, {
        method: "DELETE",
      });
      const body = await res.json();
      if (!res.ok || !body.success) {
        setActionError(body.message ?? "خطا در حذف دسته‌بندی");
        return;
      }
      setPendingDelete(null);
      setReloadToken((t) => t + 1);
    } catch {
      setActionError("ارتباط با سرور برقرار نشد");
    } finally {
      setDeleting(false);
    }
  }

  const childCount = pendingDelete ? childrenOf(pendingDelete.id).length : 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Link href="/dashboard/categories/new">
          <Button size="sm">
            <Plus className="size-4" />
            دسته‌بندی جدید
          </Button>
        </Link>
      </div>

      {moveError ? (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-danger"
        >
          {moveError}
        </div>
      ) : null}

      <Card>
        {loading ? (
          <div className="p-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="mb-3 h-10 w-full last:mb-0" />
            ))}
          </div>
        ) : error ? (
          <ErrorState onRetry={() => setReloadToken((t) => t + 1)} />
        ) : topLevel.length === 0 ? (
          <EmptyState
            icon={FolderTree}
            title="هنوز دسته‌بندی‌ای ثبت نشده"
            description="با دکمه «دسته‌بندی جدید» اولین دسته را بسازید."
          />
        ) : (
          <ul className="divide-y divide-border">
            {topLevel.map((parent, parentIndex) => {
              const children = childrenOf(parent.id);
              const isOpen = expanded.has(parent.id);
              return (
                <li key={parent.id}>
                  <div className="flex items-center gap-2 px-5 py-3">
                    <button
                      onClick={() => toggle(parent.id)}
                      disabled={children.length === 0}
                      aria-label={isOpen ? "بستن زیردسته‌ها" : "باز کردن زیردسته‌ها"}
                      className="flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted hover:bg-surface-subtle disabled:opacity-0"
                    >
                      {isOpen ? (
                        <ChevronDown className="size-4" />
                      ) : (
                        <ChevronLeft className="size-4" />
                      )}
                    </button>

                    <span className="min-w-0 flex-1 text-sm font-medium text-foreground">
                      {parent.name}
                    </span>

                    {!parent.isActive ? <Badge tone="danger">غیرفعال</Badge> : null}

                    <CategoryActions
                      isFirst={parentIndex === 0}
                      isLast={parentIndex === topLevel.length - 1}
                      busy={moving}
                      onMove={(step) => move(topLevel, parentIndex, step)}
                      onEdit={() => router.push(`/dashboard/categories/${parent.id}/edit`)}
                      onDelete={() => setPendingDelete(parent)}
                    />
                  </div>

                  {isOpen && children.length > 0 ? (
                    <ul className="border-t border-dashed border-border bg-surface-subtle/50">
                      {children.map((child, childIndex) => (
                        <li
                          key={child.id}
                          className="flex items-center gap-2 border-b border-dashed border-border py-2.5 pl-5 pr-9 sm:pr-14 last:border-0"
                        >
                          <span className="min-w-0 flex-1 text-sm text-foreground/80">
                            {child.name}
                          </span>
                          {!child.isActive ? (
                            <Badge tone="danger">غیرفعال</Badge>
                          ) : null}
                          <CategoryActions
                            isFirst={childIndex === 0}
                            isLast={childIndex === children.length - 1}
                            busy={moving}
                            onMove={(step) => move(children, childIndex, step)}
                            onEdit={() => router.push(`/dashboard/categories/${child.id}/edit`)}
                            onDelete={() => setPendingDelete(child)}
                          />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="حذف دسته‌بندی"
        description={
          childCount > 0
            ? `«${pendingDelete?.name}» و ${toPersianDigits(childCount)} زیردسته آن حذف می‌شوند. این عملیات قابل بازگشت نیست.`
            : `آیا از حذف «${pendingDelete?.name}» مطمئن هستید؟ این عملیات قابل بازگشت نیست.`
        }
        confirmLabel="حذف"
        confirmVariant="danger"
        loading={deleting}
        extraContent={
          actionError ? (
            <p role="alert" className="text-xs text-danger">
              {actionError}
            </p>
          ) : null
        }
        onCancel={() => {
          setPendingDelete(null);
          setActionError(null);
        }}
        onConfirm={handleDelete}
      />
    </div>
  );
}
