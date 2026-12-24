"use client";

import { Input } from "@/components/ui/input";

export type AddressUnitValues = { plaque: string; floor: string; unit: string };

const FIELDS: Array<{ key: keyof AddressUnitValues; label: string; optional?: boolean }> = [
  { key: "plaque", label: "پلاک" },
  { key: "floor", label: "طبقه", optional: true },
  { key: "unit", label: "واحد", optional: true },
];

/** پلاک، طبقه و واحد همیشه در یک ردیف (حتی روی موبایل). پلاک الزامی است. */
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
      {FIELDS.map(({ key, label, optional }) => (
        <div key={key} className="min-w-0">
          <label
            htmlFor={`address-${key}`}
            className="mb-1.5 block whitespace-nowrap text-xs font-medium text-foreground/70"
          >
            {label}
            {optional && (
              <span className="ms-1 text-[10px] font-normal text-foreground/45">(اختیاری)</span>
            )}
          </label>
          <Input
            id={`address-${key}`}
            className="text-center"
            maxLength={10}
            value={values[key]}
            onChange={(e) => onChange(key, e.target.value)}
          />
          {errors?.[key] && <p className="mt-1 text-xs text-danger">{errors[key][0]}</p>}
        </div>
      ))}
    </div>
  );
}
