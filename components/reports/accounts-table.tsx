import { formatINR } from "@/lib/format/inr";

export type AccountRow = {
  id: string;
  lender: string;
  type: string;
  status: string;
  sanctioned: number | null;
  credit_limit: number | null;
  balance: number | null;
  overdue: number | null;
  emi: number | null;
  opened_on: string | null;
  written_off: boolean;
  settled: boolean;
};

const typeLabel = (t: string) => t.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
const dateFmt = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" });

export function AccountsTable({ accounts }: { accounts: AccountRow[] }) {
  if (accounts.length === 0) return <p className="text-muted-foreground">No loan or card accounts on this report.</p>;
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[42rem] text-sm tabular-nums">
        <caption className="sr-only">Accounts on your credit report</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted-foreground">
            <th scope="col" className="py-2 pr-3 font-medium">Lender and type</th>
            <th scope="col" className="py-2 pr-3 font-medium">Status</th>
            <th scope="col" className="py-2 pr-3 text-right font-medium">Limit / amount</th>
            <th scope="col" className="py-2 pr-3 text-right font-medium">Balance</th>
            <th scope="col" className="py-2 pr-3 text-right font-medium">Overdue</th>
            <th scope="col" className="py-2 text-right font-medium">EMI</th>
          </tr>
        </thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.id} className="border-b border-line align-top">
              <th scope="row" className="py-3 pr-3 text-left font-normal">
                <span className="block font-medium">{a.lender}</span>
                <span className="text-xs text-muted-foreground">
                  {typeLabel(a.type)}
                  {a.opened_on && `, opened ${dateFmt.format(new Date(a.opened_on))}`}
                </span>
              </th>
              <td className="py-3 pr-3">
                {a.written_off ? <span className="font-medium text-danger">Written off</span> : a.settled ? <span className="font-medium text-gold-text">Settled</span> : <span className="capitalize">{a.status}</span>}
              </td>
              <td className="py-3 pr-3 text-right">{formatINR(a.credit_limit ?? a.sanctioned ?? 0)}</td>
              <td className="py-3 pr-3 text-right">{formatINR(a.balance ?? 0)}</td>
              <td className={`py-3 pr-3 text-right ${a.overdue ? "font-semibold text-danger" : ""}`}>{formatINR(a.overdue ?? 0)}</td>
              <td className="py-3 text-right">{a.emi ? formatINR(a.emi) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
