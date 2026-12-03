"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { YearRow } from "@/lib/finance/amortisation";
import { formatCompactINR, formatINR } from "@/lib/format/inr";
import { ChartLegend, TooltipCard } from "./chart-tooltip";
import { useChartColors } from "./use-chart-colors";

/** Principal and interest paid in each loan year, stacked. */
export function YearlyBars({ years }: { years: YearRow[] }) {
  const c = useChartColors();
  return (
    <div className="grid gap-3">
      <ChartLegend items={[{ label: "Principal", color: c.c1 }, { label: "Interest", color: c.c2 }]} />
      <div className="h-64" role="img" aria-label="Principal and interest paid each year. The schedule table below has the exact figures.">
        <ResponsiveContainer>
          <BarChart data={years} margin={{ top: 4, right: 4, bottom: 0, left: 4 }} barCategoryGap="18%">
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="year" tickLine={false} axisLine={false} tick={{ fill: c.axis, fontSize: 12 }} tickFormatter={(y) => `Y${y}`} interval="preserveStartEnd" />
            <YAxis tickLine={false} axisLine={false} tick={{ fill: c.axis, fontSize: 12 }} tickFormatter={formatCompactINR} width={56} />
            <Tooltip
              cursor={{ fill: c.grid, opacity: 0.6 }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <TooltipCard
                    title={`Year ${label}`}
                    rows={[
                      { label: "Principal", value: formatINR(Number(payload.find((p) => p.dataKey === "principal")?.value ?? 0)), color: c.c1 },
                      { label: "Interest", value: formatINR(Number(payload.find((p) => p.dataKey === "interest")?.value ?? 0)), color: c.c2 },
                    ]}
                  />
                ) : null
              }
            />
            <Bar dataKey="principal" stackId="a" fill={c.c1} stroke={c.surface} strokeWidth={1} isAnimationActive={false} />
            <Bar dataKey="interest" stackId="a" fill={c.c2} stroke={c.surface} strokeWidth={1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
