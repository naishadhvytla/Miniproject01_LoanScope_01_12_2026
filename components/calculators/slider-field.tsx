"use client";

import { useEffect, useId, useState } from "react";
import type { NumberField } from "@/lib/calculators/params";
import { formatLakhCrore, formatNumberIN } from "@/lib/format/inr";
import { cn } from "@/lib/utils";

type Unit = "rupees" | "percent" | "months" | "years" | "count";

const prefix: Partial<Record<Unit, string>> = { rupees: "₹" };
const suffix: Partial<Record<Unit, string>> = { percent: "%", months: "months", years: "years" };

/**
 * A labelled slider with a matching number box. Both are accessible
 * controls with the same label; typing commits on blur or Enter so the
 * value is not clamped mid-typing.
 */
export function SliderField({
  label,
  value,
  field,
  unit,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  field: NumberField;
  unit: Unit;
  onChange: (value: number) => void;
  hint?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => setDraft(String(value)), [value]);
  // Show Indian digit grouping (10,00,000) except while the box is being edited.
  const shown = editing ? draft : formatNumberIN(value);

  const commit = () => {
    const n = Number(draft.replace(/,/g, ""));
    if (Number.isFinite(n)) onChange(n);
    else setDraft(String(value));
  };

  const fill = ((value - field.min) / (field.max - field.min)) * 100;

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={`${id}-input`} className="text-sm font-medium">
          {label}
        </label>
        <div className="flex items-center rounded-lg border border-line-strong bg-surface focus-within:outline-2 focus-within:outline-teal">
          {prefix[unit] && <span className="pl-3 text-sm text-muted-foreground">{prefix[unit]}</span>}
          <input
            id={`${id}-input`}
            type="text"
            inputMode="decimal"
            value={shown}
            onFocus={() => {
              setEditing(true);
              // Keep the same grouped text so the browser's selection is not lost;
              // commas are stripped when the value is committed.
              setDraft(formatNumberIN(value));
            }}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              setEditing(false);
              commit();
            }}
            onKeyDown={(e) => e.key === "Enter" && commit()}
            className={cn("h-9 bg-transparent px-2 text-right text-sm font-medium tabular-nums outline-none", unit === "rupees" ? "w-32" : "w-20")}
          />
          {suffix[unit] && <span className="pr-3 text-sm text-muted-foreground">{suffix[unit]}</span>}
        </div>
      </div>
      <input
        type="range"
        aria-label={label}
        min={field.min}
        max={field.max}
        step={field.step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="ls-range"
        style={{ "--fill": `${fill}%` } as React.CSSProperties}
      />
      <p className="flex justify-between text-xs text-muted-foreground">
        <span>{hint ?? (unit === "rupees" ? formatLakhCrore(value) : "")}</span>
        <span className="sr-only">
          Range {field.min} to {field.max}
        </span>
      </p>
    </div>
  );
}
