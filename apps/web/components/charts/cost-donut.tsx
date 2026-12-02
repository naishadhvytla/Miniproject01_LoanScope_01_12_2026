"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { formatINR } from "@/lib/format/inr";
import { TooltipCard } from "./chart-tooltip";
import { useChartColors } from "./use-chart-colors";

/** Share of total repayment that is principal vs interest. */
export function CostDonut({ principal, interest, extra }: { principal: number; interest: number; extra?: { label: string; value: number } }) {
  const c = useChartColors();
  const data = [
    { name: "Principal", value: Math.max(0, principal), color: c.c1 },
    { name: "Interest", value: Math.max(0, interest), color: c.c2 },
    ...(extra && extra.value > 0 ? [{ name: extra.label, value: extra.value, color: c.c3 }] : []),
  ];
  const total = data.reduce((s, d) => s + d.value, 0);

  return (
    <div className="h-48 w-48 shrink-0" role="img" aria-label={`Principal ${formatINR(principal)}, interest ${formatINR(interest)} of ${formatINR(total)} in total`}>
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="100%" startAngle={90} endAngle={-270} stroke={c.surface} strokeWidth={2} isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.name} fill={d.color} />
            ))}
          </Pie>
          <Tooltip
            content={({ active, payload }) =>
              active && payload?.[0] ? (
                <TooltipCard
                  title={String(payload[0].name)}
                  rows={[
                    {
                      label: `${Math.round((Number(payload[0].value) / total) * 100)}% of total`,
                      value: formatINR(Number(payload[0].value)),
                      color: (payload[0].payload as { color: string }).color,
                    },
                  ]}
                />
              ) : null
            }
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
