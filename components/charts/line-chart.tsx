"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompactINR, formatINR } from "@/lib/format/inr";
import { ChartLegend, TooltipCard } from "./chart-tooltip";
import { useChartColors, type ChartColors } from "./use-chart-colors";

export type LineSeries = { key: string; label: string; color: keyof Pick<ChartColors, "c1" | "c2" | "c3">; dashed?: boolean };

/** Rupee values over time for 1–3 series, one y-axis, crosshair tooltip. */
export function RupeeLineChart({
  data,
  xKey,
  xLabel,
  series,
  ariaLabel,
  zeroBased = true,
}: {
  data: Record<string, number>[];
  xKey: string;
  xLabel: (x: number) => string;
  series: LineSeries[];
  ariaLabel: string;
  /** Start the y-axis at ₹0 (default). Turn off when every value is far from 0. */
  zeroBased?: boolean;
}) {
  const c = useChartColors();
  return (
    <div className="grid gap-3">
      {series.length > 1 && <ChartLegend items={series.map((s) => ({ label: s.label, color: c[s.color], dashed: s.dashed }))} />}
      <div className="h-64" role="img" aria-label={ariaLabel}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 4 }}>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey={xKey} tickLine={false} axisLine={false} tick={{ fill: c.axis, fontSize: 12 }} tickFormatter={xLabel} interval="preserveStartEnd" minTickGap={24} />
            <YAxis
              tickLine={false}
              axisLine={false}
              tick={{ fill: c.axis, fontSize: 12 }}
              tickFormatter={formatCompactINR}
              width={56}
              domain={zeroBased ? [0, "auto"] : ["auto", "auto"]}
            />
            <Tooltip
              cursor={{ stroke: c.axis, strokeDasharray: "3 3" }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <TooltipCard
                    title={xLabel(Number(label))}
                    rows={series.map((s) => ({
                      label: s.label,
                      value: formatINR(Number(payload.find((p) => p.dataKey === s.key)?.value ?? 0)),
                      color: c[s.color],
                    }))}
                  />
                ) : null
              }
            />
            {series.map((s) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                stroke={c[s.color]}
                strokeWidth={2}
                strokeDasharray={s.dashed ? "6 4" : undefined}
                dot={false}
                activeDot={{ r: 5, stroke: c.surface, strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
