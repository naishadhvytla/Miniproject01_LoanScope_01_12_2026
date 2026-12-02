"use client";

import { Fragment, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ScheduleRow, YearRow } from "@/lib/finance/amortisation";
import { formatINR } from "@/lib/format/inr";

/**
 * Amortisation table by loan year; each year expands to its months.
 * Months render only when opened, so 30-year loans stay light.
 */
export function ScheduleTable({ years, schedule }: { years: YearRow[]; schedule: ScheduleRow[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[34rem] text-sm tabular-nums">
        <caption className="sr-only">Repayment schedule by year</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted-foreground">
            <th scope="col" className="py-2 pr-3 font-medium">Year</th>
            <th scope="col" className="py-2 pr-3 text-right font-medium">Principal</th>
            <th scope="col" className="py-2 pr-3 text-right font-medium">Interest</th>
            <th scope="col" className="py-2 pr-3 text-right font-medium">Total paid</th>
            <th scope="col" className="py-2 text-right font-medium">Balance at year end</th>
          </tr>
        </thead>
        <tbody>
          {years.map((y) => (
            <Fragment key={y.year}>
              <tr className="border-b border-line">
                <th scope="row" className="py-2 pr-3 text-left font-medium">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 hover:text-accent"
                    aria-expanded={open === y.year}
                    onClick={() => setOpen(open === y.year ? null : y.year)}
                  >
                    <ChevronDown className={`size-4 transition-transform ${open === y.year ? "rotate-180" : ""}`} aria-hidden="true" />
                    Year {y.year}
                  </button>
                </th>
                <td className="py-2 pr-3 text-right">{formatINR(y.principal)}</td>
                <td className="py-2 pr-3 text-right">{formatINR(y.interest)}</td>
                <td className="py-2 pr-3 text-right">{formatINR(y.paid)}</td>
                <td className="py-2 text-right">{formatINR(y.closing)}</td>
              </tr>
              {open === y.year &&
                schedule
                  .filter((r) => Math.ceil(r.month / 12) === y.year)
                  .map((r) => (
                    <tr key={r.month} className="border-b border-line bg-rail text-xs">
                      <th scope="row" className="py-1.5 pr-3 pl-6 text-left font-normal text-muted-foreground">
                        Month {r.month}
                        {r.dueDate && ` (${new Date(r.dueDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" })})`}
                      </th>
                      <td className="py-1.5 pr-3 text-right">{formatINR(r.principal)}</td>
                      <td className="py-1.5 pr-3 text-right">{formatINR(r.interest)}</td>
                      <td className="py-1.5 pr-3 text-right">{formatINR(r.emi)}</td>
                      <td className="py-1.5 text-right">{formatINR(r.closing)}</td>
                    </tr>
                  ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
