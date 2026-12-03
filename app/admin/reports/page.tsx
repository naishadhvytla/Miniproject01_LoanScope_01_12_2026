import type { Metadata } from "next";
import Link from "next/link";
import { sql } from "@/lib/db";
import type { ReportFlag } from "@/lib/reports/types";

export const metadata: Metadata = { title: "Report reviews" };
export const dynamic = "force-dynamic";

const SHOW = { queue: ["needs_review"], reviewed: ["analysed", "rejected", "expired"] } as const;

export default async function ReportQueuePage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { show = "queue" } = await searchParams;
  const reviewed = show === "reviewed";
  const rows = await sql<{
    id: string; status: string; bureau: string | null; credit_score: number | null; confidence: number | null; flags: ReportFlag[];
    created_at: string; reviewed_at: string | null; customer: string | null; has_file: boolean;
  }>(
    `select r.id, r.status, r.bureau, r.credit_score, r.confidence, r.flags, r.created_at, r.reviewed_at, p.full_name as customer,
            exists (select 1 from public.report_files f where f.report_id = r.id) as has_file
       from public.credit_reports r left join public.profiles p on p.id = r.user_id
      where r.status = any($1) and ($2 = false or r.reviewed_by is not null)
      order by ${reviewed ? "r.reviewed_at desc" : "r.created_at asc"} limit 200`,
    [reviewed ? [...SHOW.reviewed] : [...SHOW.queue], reviewed],
  );
  return (
    <div>
      <h1 className="text-2xl font-semibold">Report reviews</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        Reports the automatic checks could not verify. Compare the PDF with the extracted data, correct the score or date if needed, then accept or reject.
      </p>
      <nav aria-label="Filter" className="mt-4 flex gap-2 text-sm">
        {(["queue", "reviewed"] as const).map((k) => (
          <Link
            key={k}
            href={`/admin/reports?show=${k}`}
            aria-current={k === show ? "page" : undefined}
            className={`rounded-full border px-3 py-1 ${k === show ? "border-accent text-accent" : "border-line text-muted-foreground"}`}
          >
            {k === "queue" ? "To review" : "Reviewed"}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="mt-8 text-muted-foreground">{reviewed ? "No reviewed reports yet." : "No reports waiting for review."}</p>
      ) : (
        <div className="relative mt-6 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="bg-rail text-left">
              <tr>
                <th scope="col" className="p-3">Customer</th>
                <th scope="col" className="p-3">Bureau</th>
                <th scope="col" className="p-3 text-right">Score</th>
                <th scope="col" className="p-3 text-right">Confidence</th>
                <th scope="col" className="p-3">Flags</th>
                <th scope="col" className="p-3">{reviewed ? "Reviewed" : "Uploaded"}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line align-top">
                  <th scope="row" className="p-3 text-left font-medium">
                    <Link href={`/admin/reports/${r.id}`} className="text-accent hover:underline">
                      {r.customer ?? "Unnamed customer"}
                    </Link>
                    {reviewed && <span className="block text-xs capitalize text-muted-foreground">{r.status}</span>}
                  </th>
                  <td className="p-3 uppercase">{r.bureau ?? "—"}</td>
                  <td className="p-3 text-right tabular-nums">{r.credit_score ?? "—"}</td>
                  <td className="p-3 text-right tabular-nums">{r.confidence == null ? "—" : `${Math.round(Number(r.confidence) * 100)}%`}</td>
                  <td className="p-3">
                    <ul className="grid gap-0.5">
                      {(r.flags ?? []).filter((f) => f.severity !== "info").slice(0, 3).map((f) => (
                        <li key={f.code} className={f.severity === "critical" ? "text-danger" : ""}>{f.message}</li>
                      ))}
                    </ul>
                  </td>
                  <td className="p-3 whitespace-nowrap">{new Date(reviewed ? r.reviewed_at! : r.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
