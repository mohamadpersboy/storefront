"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { applyMoneyEdit, formatMoneyInput } from "@/lib/utils/money-input";

type MoneyInputProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type" | "inputMode"
> & {
  value: string | number | null;
  /** فقط رقم انگلیسی، بدون جداکننده. فیلد خالی = رشته خالی. */
  onValueChange: (digits: string) => void;
};

/**
 * تنها فیلد ورود مبلغ در پروژه. هنگام تایپ سه‌رقم سه‌رقم جدا می‌کند؛
 * جداکننده فقط نمایشی است و هرگز به فرم یا سرور نمی‌رسد.
 */
export function MoneyInput({
  value,
  onValueChange,
  onBlur,
  dir = "ltr",
  ...props
}: MoneyInputProps) {
  // متن در حال ویرایش (مثلاً با صفر اول)؛ اگر مقدار از بیرون عوض شود کنار می‌رود.
  const [draft, setDraft] = useState<string | null>(null);
  const current = value === null ? "" : String(value);
  const shown = draft !== null && Number(draft) === Number(current) ? draft : current;

  return (
    <Input
      autoComplete="off"
      {...props}
      type="text"
      inputMode="numeric"
      dir={dir}
      value={formatMoneyInput(shown)}
      onChange={(e) => {
        const input = e.currentTarget;
        const edit = applyMoneyEdit({
          previous: shown,
          text: input.value,
          caret: input.selectionStart ?? input.value.length,
          inputType: (e.nativeEvent as InputEvent).inputType,
        });
        // متن همین‌جا نوشته می‌شود تا React آن را عوض نکند و مکان‌نما به آخر نپرد.
        input.value = formatMoneyInput(edit.digits);
        input.setSelectionRange(edit.caret, edit.caret);
        setDraft(edit.digits);
        onValueChange(edit.digits.replace(/^0+(?=\d)/, ""));
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
}
