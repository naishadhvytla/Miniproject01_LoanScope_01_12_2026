"use client";

import { useEffect, useId, useState } from "react";
import { formatNumberIN } from "@/lib/format/inr";

/** Compact labelled number input (no slider), grouped as 10,00,000 when idle. */
export function NumberBox({
  label,
  value,
  onChange,
  prefix,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  prefix?: string;
  suffix?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft.replace(/,/g, ""));
    if (Number.isFinite(n)) onChange(n);
    else setDraft(String(value));
  };
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <div className="flex items-center rounded-lg border border-line-strong bg-surface focus-within:outline-2 focus-within:outline-teal">
        {prefix && <span className="pl-3 text-sm text-muted-foreground">{prefix}</span>}
        <input
          id={id}
          type="text"
          inputMode="decimal"
          value={editing ? draft : formatNumberIN(value)}
          onFocus={() => {
            setEditing(true);
            // Keep the grouped text so the selection is not lost; commas are stripped on commit.
            setDraft(formatNumberIN(value));
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setEditing(false);
            commit();
          }}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          className="h-10 w-full min-w-0 bg-transparent px-2 text-right text-sm font-medium tabular-nums outline-none"
        />
        {suffix && <span className="pr-3 text-sm text-muted-foreground">{suffix}</span>}
      </div>
    </div>
  );
}
