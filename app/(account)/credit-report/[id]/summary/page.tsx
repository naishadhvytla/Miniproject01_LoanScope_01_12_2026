import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { Container } from "@/components/layout/container";
import { PrintButton } from "@/components/reports/report-actions";
import { bandFor } from "@/components/reports/score-gauge";
import { requireUser } from "@/lib/auth/session";
import { formatINR, formatRatioPercent } from "@/lib/format/inr";
import { getReportDetail } from "@/lib/reports/queries";

export const metadata: Metadata = { title: "Credit report summary", robots: { index: false } };
const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric" });

/**
 * A one-page, print-friendly summary. "Save as PDF" uses the browser's own
 * print-to-PDF, so no report data is sent to any other service.
 */
export default async function SummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/credit-report/${id}/summary`);
  const detail = await getReportDetail(id, user.id);
  if (!detail) notFound();
  const { report, features, insights } = detail;
  const band = bandFor(report.credit_score);

  return (
    <Container className="max-w-3xl py-10 print:py-0">
      <div className="mb-8 flex items-center justify-between gap-4 print:hidden">
        <p className="text-sm text-muted-foreground">Choose “Save as PDF” as the printer to download.</p>
        <PrintButton />
      </div>
      <article className="grid gap-6 text-sm">
        <header className="flex items-start justify-between gap-4 border-b border-line pb-4">
          <Logo />
          <p className="text-right text-xs text-muted-foreground">
            LoanScope summary<br />Generated {dateFmt.format(new Date())}
          </p>
        </header>
        <section>
          <h1 className="text-2xl font-semibold">Credit report summary</h1>
          <p className="mt-1 text-muted-foreground">
            {report.bureau?.toUpperCase()} report dated {report.report_date ? dateFmt.format(new Date(report.report_date)) : "—"}
          </p>
          <p className="mt-4 font-display text-4xl font-semibold">{report.credit_score ?? report.score_note ?? "No score"}</p>
          <p className="text-muted-foreground">{band ? `${band.label} (300–900 scale)` : "New to credit"}</p>
        </section>
        <section className="grid grid-cols-2 gap-4 rounded-lg border border-line p-4 sm:grid-cols-4">
          <div><p className="text-xs text-muted-foreground">Open accounts</p><p className="font-semibold">{String(features.active_accounts ?? 0)}</p></div>
          <div><p className="text-xs text-muted-foreground">Outstanding</p><p className="font-semibold">{formatINR(Number(features.total_outstanding ?? 0))}</p></div>
          <div><p className="text-xs text-muted-foreground">EMIs a month</p><p className="font-semibold">{formatINR(Number(features.total_existing_emi ?? 0))}</p></div>
          <div><p className="text-xs text-muted-foreground">Card usage</p><p className="font-semibold">{features.credit_utilisation == null ? "—" : formatRatioPercent(Number(features.credit_utilisation))}</p></div>
        </section>
        <section>
          <h2 className="text-lg font-semibold">What affects your score</h2>
          <ul className="mt-2 grid gap-2">
            {(insights.factors ?? []).map((f) => <li key={f.key}><strong>{f.title}:</strong> {f.explanation}</li>)}
          </ul>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Improvement plan</h2>
          <ol className="mt-2 grid list-decimal gap-2 pl-5">
            {(insights.improvement_plan ?? []).map((a) => <li key={a.priority}><strong>{a.action}.</strong> {a.why} ({a.estimated_effect})</li>)}
          </ol>
        </section>
        <footer className="border-t border-line pt-4 text-xs leading-relaxed text-muted-foreground">
          LoanScope provides indicative eligibility and guidance using AI models. It is not a bank or an RBI-registered
          NBFC. Final loan sanction is subject to lender policies. Score effects are estimates.
        </footer>
      </article>
    </Container>
  );
}
