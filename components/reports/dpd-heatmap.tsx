import { cn } from "@/lib/utils";

/** Payment history grid: one row per account, one cell per month (PRD §5.3). */
type Entry = { month: string; value: string };

function days(code: string): number | null {
  const c = code.trim().toUpperCase();
  if (["XXX", "---", "NA", ""].includes(c)) return null;
  if (/^\d+$/.test(c)) return Number(c);
  return { STD: 0, SMA: 30, SUB: 90, DBT: 180, LSS: 180 }[c] ?? null;
}

const levels = [
  { test: (d: number | null) => d === null, label: "Not reported", className: "bg-muted" },
  { test: (d: number | null) => d === 0, label: "On time", className: "bg-teal" },
  { test: (d: number | null) => d !== null && d > 0 && d < 30, label: "1–29 days late", className: "bg-gold/50" },
  { test: (d: number | null) => d !== null && d >= 30 && d < 90, label: "30–89 days late", className: "bg-gold" },
  { test: (d: number | null) => d !== null && d >= 90, label: "90+ days late", className: "bg-danger" },
];
const levelFor = (d: number | null) => levels.find((l) => l.test(d))!;

function lastMonths(reportDate: string, n: number): string[] {
  const [y, m] = reportDate.split("-").map(Number) as [number, number];
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (n - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

const monthLabel = (key: string) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

export function DpdHeatmap({ accounts, reportDate }: { accounts: { id: string; lender: string; history: Entry[] }[]; reportDate: string }) {
  const months = lastMonths(reportDate, 24);
  const rows = accounts.filter((a) => a.history.length > 0);
  if (rows.length === 0) return <p className="text-muted-foreground">No monthly payment history was reported.</p>;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
        {levels.map((l) => (
          <li key={l.label} className="flex items-center gap-1.5">
            <span className={cn("size-3 rounded-sm", l.className)} aria-hidden="true" />
            {l.label}
          </li>
        ))}
      </ul>
      <div className="relative min-w-0 overflow-x-auto">
        <table className="text-xs">
          <caption className="sr-only">Monthly payment status for the last 24 months</caption>
          <thead>
            <tr>
              <th scope="col" className="sr-only">Account</th>
              {months.map((m, i) => (
                <th key={m} scope="col" className="px-0.5 pb-1 font-normal text-muted-foreground">
                  <span className={i % 3 === 0 ? "" : "sr-only"}>{monthLabel(m)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => {
              const byMonth = new Map(a.history.map((e) => [e.month, e.value]));
              return (
                <tr key={a.id}>
                  <th scope="row" className="max-w-40 truncate pr-3 text-left font-medium">{a.lender}</th>
                  {months.map((m) => {
                    const raw = byMonth.get(m);
                    const level = levelFor(raw === undefined ? null : days(raw));
                    return (
                      <td key={m} className="p-0.5">
                        <span title={`${monthLabel(m)}: ${level.label}`} className={cn("block size-4 rounded-sm", level.className)}>
                          <span className="sr-only">{level.label}</span>
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
