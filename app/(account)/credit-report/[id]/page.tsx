import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarClock, Sparkles } from "lucide-react";
import { Container } from "@/components/layout/container";
import { AccountsTable } from "@/components/reports/accounts-table";
import { DpdHeatmap } from "@/components/reports/dpd-heatmap";
import { FactorCards } from "@/components/reports/factor-cards";
import { ImprovementPlan } from "@/components/reports/improvement-plan";
import { ProcessingRefresh } from "@/components/reports/processing-refresh";
import { ReportActions } from "@/components/reports/report-actions";
import { ScoreGauge } from "@/components/reports/score-gauge";
import { Alert } from "@/components/ui/alert";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { formatINR, formatRatioPercent } from "@/lib/format/inr";
import { daysLeft, getReportDetail } from "@/lib/reports/queries";
import { reportErrorText, reportStatusLabels } from "@/lib/reports/types";

export const metadata: Metadata = { title: "Your credit report", robots: { index: false } };

const bureauName: Record<string, string> = { cibil: "TransUnion CIBIL", experian: "Experian", equifax: "Equifax", crif: "CRIF High Mark" };
const STALLED_MS = 8 * 60_000;
const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric" });

type Props = { params: Promise<{ id: string }> };

export default async function ReportPage({ params }: Props) {
  const { id } = await params;
  const user = await requireUser(`/credit-report/${id}`);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const detail = await getReportDetail(id, user.id);
  if (!detail) notFound();
  const { report, features, insights, accounts, enquiries } = detail;
  const remaining = daysLeft(report.expires_at);
  // A report the reader could not handle has no figures until an officer enters them.
  const usable = (report.status === "analysed" || report.status === "needs_review") && Object.keys(features).length > 0;
  // Background reading normally finishes in seconds, at most a few minutes.
  const stalled = Date.now() - new Date(report.updated_at).getTime() > STALLED_MS;

  return (
    <Container className="py-10 md:py-12">
      <Breadcrumbs items={[{ href: "/profile#documents", label: "Your account" }, { label: "Credit report" }]} />
      <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold sm:text-4xl">Your credit report</h1>
          <p className="mt-2 text-muted-foreground">
            {report.bureau ? bureauName[report.bureau] : "Bureau not identified"}
            {report.source === "aggregator" && " (via a partner site)"}
            {report.report_date && `, dated ${dateFmt.format(new Date(report.report_date))}`}
          </p>
        </div>
        <span className="rounded-full border border-line px-3 py-1 text-sm font-medium">{reportStatusLabels[report.status] ?? report.status}</span>
      </div>

      {/* ---- Status-specific messages ---- */}
      <div className="mt-6 grid gap-4">
        {(report.status === "processing" || report.status === "uploaded") && !stalled && (
          <Alert tone="info" title="Reading your report…">
            <p>We are reading and checking your report. This page updates by itself.</p>
            <ProcessingRefresh startedAt={String(report.updated_at)} />
          </Alert>
        )}
        {(report.status === "processing" || report.status === "uploaded") && stalled && (
          <Alert tone="warning" title="This report was not analysed">
            <p>Something interrupted the analysis. Please upload the report again.</p>
            <Link href="/credit-report/upload" className={`${buttonVariants({ size: "sm" })} mt-3`}>Upload again</Link>
          </Alert>
        )}
        {report.status === "rejected" && (
          <Alert tone="error" title="We could not use this report">
            <p>{reportErrorText[report.error ?? ""] ?? report.flags[0]?.message ?? "Please upload it again."}</p>
            <Link href="/credit-report/upload" className={`${buttonVariants({ size: "sm" })} mt-3`}>Upload again</Link>
          </Alert>
        )}
        {report.status === "expired" && (
          <Alert tone="warning" title="This report is too old">
            Reports must be from the last 90 days. Download a fresh one from the bureau and upload it.
            <Link href="/credit-report/upload" className={`${buttonVariants({ size: "sm" })} mt-3 flex w-fit`}>Upload a newer report</Link>
          </Alert>
        )}
        {report.status === "needs_review" && (
          <Alert tone="warning" title="A LoanScope officer is reviewing this report">
            <p>Eligibility opens once the review is complete. We found:</p>
            <ul className="mt-2 list-disc pl-5">
              {report.flags.filter((f) => f.severity !== "info").map((f) => <li key={f.code}>{f.message}</li>)}
            </ul>
          </Alert>
        )}
        {report.status === "analysed" && remaining !== null && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CalendarClock className="size-4" aria-hidden="true" />
            Valid for eligibility for {Math.max(0, remaining)} more {remaining === 1 ? "day" : "days"} (until {dateFmt.format(new Date(report.expires_at!))}).
          </p>
        )}
      </div>

      {usable && (
        <>
          <section aria-labelledby="score-heading" className="mt-8 grid gap-8 rounded-xl border border-line bg-surface p-6 md:grid-cols-[auto_1fr] md:items-center">
            <ScoreGauge score={report.credit_score} note={report.score_note} />
            <div>
              <h2 id="score-heading" className="sr-only">Score and summary</h2>
              <dl className="grid grid-cols-2 gap-5 sm:grid-cols-4">
                <Stat label="Open accounts" value={String(features.active_accounts ?? 0)} />
                <Stat label="Outstanding" value={formatINR(Number(features.total_outstanding ?? 0))} />
                <Stat label="EMIs a month" value={formatINR(Number(features.total_existing_emi ?? 0))} />
                <Stat label="Card usage" value={features.credit_utilisation == null ? "—" : formatRatioPercent(Number(features.credit_utilisation))} />
              </dl>
              {insights.summary && (
                <div className="mt-6 rounded-lg bg-rail p-4 text-sm leading-relaxed">
                  <p>{insights.summary}</p>
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Sparkles className="size-3.5" aria-hidden="true" /> AI-generated, for guidance only
                  </p>
                </div>
              )}
            </div>
          </section>

          <section aria-labelledby="factors-heading" className="mt-12">
            <h2 id="factors-heading" className="text-2xl font-semibold">What affects your score</h2>
            <div className="mt-5"><FactorCards factors={insights.factors ?? []} /></div>
          </section>

          <section aria-labelledby="plan-heading" className="mt-12">
            <h2 id="plan-heading" className="text-2xl font-semibold">Your score improvement plan</h2>
            <p className="mt-2 text-sm text-muted-foreground">In order of impact. Score changes are estimates; bureaus do not publish their formulas.</p>
            <div className="mt-5"><ImprovementPlan actions={insights.improvement_plan ?? []} /></div>
          </section>

          <section aria-labelledby="accounts-heading" className="mt-12 rounded-xl border border-line bg-surface p-6">
            <h2 id="accounts-heading" className="mb-4 text-xl font-semibold">Accounts</h2>
            <AccountsTable accounts={accounts} />
          </section>

          {report.report_date && (
            <section aria-labelledby="history-heading" className="mt-8 rounded-xl border border-line bg-surface p-6">
              <h2 id="history-heading" className="mb-4 text-xl font-semibold">Payment history, last 24 months</h2>
              <DpdHeatmap reportDate={report.report_date} accounts={accounts.map((a) => ({ id: a.id, lender: a.lender, history: (a.dpd_history ?? []) as { month: string; value: string }[] }))} />
            </section>
          )}

          <section aria-labelledby="enquiries-heading" className="mt-8 rounded-xl border border-line bg-surface p-6">
            <h2 id="enquiries-heading" className="mb-4 text-xl font-semibold">Recent enquiries</h2>
            {enquiries.length === 0 ? (
              <p className="text-muted-foreground">No lender enquiries on this report.</p>
            ) : (
              <ol className="relative grid gap-4 border-l border-line pl-5">
                {enquiries.map((e) => (
                  <li key={e.id}>
                    <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full bg-teal" aria-hidden="true" />
                    <p className="font-medium">{e.lender}</p>
                    <p className="text-sm text-muted-foreground">
                      {dateFmt.format(new Date(e.date))}
                      {e.purpose && `, ${e.purpose}`}
                      {e.amount ? `, ${formatINR(e.amount)}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}

      <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-line pt-6">
        <ReportActions reportId={report.id} canDownload={usable} />
        {report.status === "analysed" && (
          <Link href="/eligibility" className={buttonVariants()}>See where I am eligible</Link>
        )}
      </div>
    </Container>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-display text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
