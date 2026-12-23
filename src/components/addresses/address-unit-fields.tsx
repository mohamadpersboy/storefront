"use client";

import { Input } from "@/components/ui/input";

export type AddressUnitValues = { plaque: string; floor: string; unit: string };

const FIELDS: Array<{ key: keyof AddressUnitValues; label: string }> = [
  { key: "plaque", label: "پلاک" },
  { key: "floor", label: "طبقه" },
  { key: "unit", label: "واحد" },
];

/** پلاک، طبقه و واحد همیشه در یک ردیف (حتی روی موبایل). هر سه اختیاری‌اند. */
export function AddressUnitFields({
  values,
  onChange,
  errors,
}: {
  values: AddressUnitValues;
  onChange: (key: keyof AddressUnitValues, value: string) => void;
  errors?: Record<string, string[]>;
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {FIELDS.map(({ key, label }) => (
        <div key={key} className="min-w-0">
          <label
            htmlFor={`address-${key}`}
            className="mb-1.5 block text-xs font-medium text-foreground/70"
          >
            {label}
          </label>
          <Input
            id={`address-${key}`}
            className="text-center"
            maxLength={10}
            placeholder="اختیاری"
            value={values[key]}
            onChange={(e) => onChange(key, e.target.value)}
          />
          {errors?.[key] && <p className="mt-1 text-xs text-danger">{errors[key][0]}</p>}
        </div>
      ))}
    </div>
  );
}
