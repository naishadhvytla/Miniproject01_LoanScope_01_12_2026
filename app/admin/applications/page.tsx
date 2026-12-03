import type { Metadata } from "next";
import Link from "next/link";
import { ApplicationStatus } from "@/components/applications/status";
import { formatINR, formatTenure } from "@/lib/format/inr";
import { sql } from "@/lib/db";

export const metadata: Metadata = { title: "Applications" };

const FILTERS = { queue: ["submitted", "under_review"], approved: ["approved", "disbursed", "active"], rejected: ["rejected"], all: [] as string[] };

type Props = { searchParams: Promise<{ show?: string }> };

export default async function ApplicationsQueuePage({ searchParams }: Props) {
  const { show = "queue" } = await searchParams;
  const filter = FILTERS[show as keyof typeof FILTERS] ?? FILTERS.queue;
  const apps = await sql<{
    id: string; reference_no: string; status: string; amount: number; tenure_months: number; submitted_at: string | null; created_at: string;
    product: { name: string }; applicant: { full_name: string | null } | null; assessment: { predictions: { approval_prob: number; risk_band: string } | null } | null;
  }>(
    `select a.id, a.reference_no, a.status, a.amount, a.tenure_months, a.submitted_at, a.created_at,
            json_build_object('name', p.name) as product,
            json_build_object('full_name', pr.full_name) as applicant,
            json_build_object('predictions', (select row_to_json(x) from (select approval_prob, risk_band from public.predictions where assessment_id = a.assessment_id) x)) as assessment
       from public.loan_applications a
       join public.loan_products p on p.id = a.product_id
       left join public.profiles pr on pr.id = a.user_id
      where a.status <> 'draft' and (cardinality($1::text[]) = 0 or a.status = any($1))
      order by a.submitted_at asc nulls last limit 200`,
    [filter],
  );

  return (
    <div>
      <h1 className="text-2xl font-semibold">Applications</h1>
      <nav aria-label="Filter" className="mt-4 flex flex-wrap gap-2 text-sm">
        {Object.keys(FILTERS).map((k) => (
          <Link
            key={k}
            href={`/admin/applications?show=${k}`}
            aria-current={k === show ? "page" : undefined}
            className={`rounded-full border px-3 py-1 capitalize ${k === show ? "border-accent text-accent" : "border-line text-muted-foreground"}`}
          >
            {k === "queue" ? "To review" : k}
          </Link>
        ))}
      </nav>
      {apps.length === 0 ? (
        <p className="mt-8 text-muted-foreground">Nothing here.</p>
      ) : (
        <div className="relative mt-6 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[48rem] text-sm">
            <thead className="bg-rail text-left">
              <tr>
                <th scope="col" className="p-3">Reference</th>
                <th scope="col" className="p-3">Applicant</th>
                <th scope="col" className="p-3">Product</th>
                <th scope="col" className="p-3 text-right">Amount</th>
                <th scope="col" className="p-3 text-right">Approval est.</th>
                <th scope="col" className="p-3">Submitted</th>
                <th scope="col" className="p-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {apps.map((a) => {
                const pred = (a.assessment as unknown as { predictions: { approval_prob: number; risk_band: string } | { approval_prob: number; risk_band: string }[] | null } | null)?.predictions;
                const p = Array.isArray(pred) ? pred[0] : pred;
                return (
                  <tr key={a.id} className="border-t border-line">
                    <th scope="row" className="p-3 text-left font-medium">
                      <Link href={`/admin/applications/${a.id}`} className="text-accent hover:underline">
                        {a.reference_no}
                      </Link>
                    </th>
                    <td className="p-3">{(a.applicant as unknown as { full_name: string | null })?.full_name ?? "—"}</td>
                    <td className="p-3">{(a.product as unknown as { name: string }).name}</td>
                    <td className="p-3 text-right tabular-nums">
                      {formatINR(Number(a.amount))}
                      <span className="block text-xs text-muted-foreground">{formatTenure(a.tenure_months)}</span>
                    </td>
                    <td className="p-3 text-right tabular-nums">{p ? `${Math.round(Number(p.approval_prob) * 100)}% · ${p.risk_band}` : "—"}</td>
                    <td className="p-3">{a.submitted_at ? new Date(a.submitted_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—"}</td>
                    <td className="p-3">
                      <ApplicationStatus status={a.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
