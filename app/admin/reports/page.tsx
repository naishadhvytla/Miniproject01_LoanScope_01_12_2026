import type { Metadata } from "next";
import Link from "next/link";
import { STALLED_MINUTES } from "@/lib/admin/server";
import { sql } from "@/lib/db";
import { reportErrorText, reportStatusLabels, type ReportFlag } from "@/lib/reports/types";

export const metadata: Metadata = { title: "Report reviews" };
export const dynamic = "force-dynamic";

const TABS = { queue: "To review", all: "All reports", reviewed: "Reviewed" } as const;
type Tab = keyof typeof TABS;

export default async function ReportQueuePage({ searchParams }: { searchParams: Promise<{ show?: string; q?: string }> }) {
  const params = await searchParams;
  const show: Tab = params.show === "all" || params.show === "reviewed" ? params.show : "queue";
  const q = (params.q ?? "").trim().slice(0, 80);
  const reviewed = show === "reviewed";
  // To review: flagged reports, plus any stuck "being read" for too long.
  const where = {
    queue: `(r.status = 'needs_review' or (r.status in ('processing', 'uploaded') and r.updated_at < now() - make_interval(mins => ${STALLED_MINUTES})))`,
    all: "true",
    reviewed: "r.reviewed_by is not null",
  }[show];
  const rows = await sql<{
    id: string; status: string; error: string | null; bureau: string | null; credit_score: number | null; confidence: number | null; flags: ReportFlag[];
    created_at: string; reviewed_at: string | null; customer: string | null; email: string | null; has_file: boolean;
  }>(
    `select r.id, r.status, r.error, r.bureau, r.credit_score, r.confidence, r.flags, r.created_at, r.reviewed_at,
            p.full_name as customer, p.email, exists (select 1 from public.report_files f where f.report_id = r.id) as has_file
       from public.credit_reports r left join public.profiles p on p.id = r.user_id
      where ${where} and ($1 = '' or p.full_name ilike '%' || $1 || '%' or p.email ilike '%' || $1 || '%')
      order by ${reviewed ? "r.reviewed_at desc" : show === "all" ? "r.created_at desc" : "r.created_at asc"} limit 200`,
    [q],
  );
  return (
    <div>
      <h1 className="text-2xl font-semibold">Report reviews</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        Reports the automatic checks could not verify or could not read, and reports stuck while being read. Compare the PDF with the extracted data, enter or correct the
        figures, then accept or reject. Reports that passed every check are accepted automatically; see them under All reports.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter" className="flex gap-2 text-sm">
          {(Object.keys(TABS) as Tab[]).map((k) => (
            <Link
              key={k}
              href={`/admin/reports?show=${k}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              aria-current={k === show ? "page" : undefined}
              className={`rounded-full border px-3 py-1 ${k === show ? "border-accent text-accent" : "border-line text-muted-foreground"}`}
            >
              {TABS[k]}
            </Link>
          ))}
        </nav>
        <form className="flex gap-2" action="/admin/reports">
          <input type="hidden" name="show" value={show} />
          <label htmlFor="report-search" className="sr-only">Search by customer name or email</label>
          <input id="report-search" name="q" defaultValue={q} placeholder="Customer name or email" className="h-9 w-56 rounded-lg border border-line-strong bg-surface px-3 text-sm" />
          <button type="submit" className="h-9 rounded-lg border border-line-strong px-3 text-sm font-medium hover:bg-muted">Search</button>
        </form>
      </div>
      {rows.length === 0 ? (
        <p className="mt-8 text-muted-foreground">{reviewed ? "No reviewed reports yet." : show === "all" ? "No reports found." : "No reports waiting for review."}</p>
      ) : (
        <div className="relative mt-6 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="bg-rail text-left">
              <tr>
                <th scope="col" className="p-3">Customer</th>
                <th scope="col" className="p-3">Status</th>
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
                    {r.email && <span className="block text-xs text-muted-foreground">{r.email}</span>}
                  </th>
                  <td className="p-3">
                    {r.status === "processing" || r.status === "uploaded" ? "Being read" : (reportStatusLabels[r.status] ?? r.status)}
                    {r.status === "rejected" && r.error && <span className="block text-xs text-muted-foreground">{reportErrorText[r.error] ?? r.error}</span>}
                    {!r.has_file && <span className="block text-xs text-muted-foreground">PDF not stored</span>}
                  </td>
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
