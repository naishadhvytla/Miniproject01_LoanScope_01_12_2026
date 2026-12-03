import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApplicationStatus } from "@/components/applications/status";
import { Container } from "@/components/layout/container";
import { PayEmiButton } from "@/components/repayments/pay-button";
import { PrepaymentSimulator } from "@/components/repayments/prepayment-simulator";
import { ProgressRing } from "@/components/repayments/progress-ring";
import { Alert } from "@/components/ui/alert";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { requireUser } from "@/lib/auth/session";
import { sqlOne } from "@/lib/db";
import { formatINR, formatTenure } from "@/lib/format/inr";
import { EW_FACTOR_LABELS } from "@/lib/ml/early-warning";
import { foreclosureQuote, loanProgress, todayIst } from "@/lib/repayments/schedule";
import { runDailyJobIfStale, scheduleFor } from "@/lib/repayments/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Repayment schedule", robots: { index: false } };

const STATUS: Record<string, { label: string; className: string }> = {
  paid: { label: "Paid", className: "text-accent" },
  due: { label: "Due", className: "font-medium text-gold-text" },
  overdue: { label: "Overdue", className: "font-medium text-danger" },
  partially_paid: { label: "Part paid", className: "text-gold-text" },
  upcoming: { label: "Upcoming", className: "text-muted-foreground" },
};

const date = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const money = (n: number) => formatINR(Math.round(Number(n)));

export default async function RepaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(`/repayments/${id}`);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const loan = await sqlOne<{ id: string; reference_no: string; status: string; amount: number; rate: number; tenure_months: number; product: string; rate_type: "fixed" | "floating" }>(
    `select a.id, a.reference_no, a.status, a.amount, a.rate, a.tenure_months, p.name as product, coalesce(p.rules ->> 'rate_type', 'fixed') as rate_type
       from public.loan_applications a join public.loan_products p on p.id = a.product_id
      where a.id = $1 and a.user_id = $2`,
    [id, user.id],
  );
  if (!loan) notFound();
  await runDailyJobIfStale().catch(() => false);
  const rows = await scheduleFor(id);
  if (rows.length === 0) notFound();
  const warning = await sqlOne<{ miss_prob: number; risk_band: string; factors: { feature: string }[]; month_no: number }>(
    "select miss_prob, risk_band, factors, month_no from public.early_warnings where application_id = $1 order by month_no desc limit 1",
    [id],
  );
  const progress = loanProgress(rows);
  const today = todayIst();
  const quote = loan.status === "active" ? foreclosureQuote(rows, Number(loan.rate), loan.rate_type, today) : null;
  const totalInterest = rows.reduce((s, r) => s + Number(r.interest), 0);

  return (
    <Container className="py-10 md:py-14">
      <Breadcrumbs items={[{ href: "/repayments", label: "Repayments" }, { label: loan.reference_no }]} />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">{loan.product}</h1>
        <ApplicationStatus status={loan.status} className="text-sm" />
      </div>
      <p className="mt-1 text-muted-foreground">
        {loan.reference_no} · {formatINR(Number(loan.amount))} at {Number(loan.rate).toFixed(2)}% for {formatTenure(loan.tenure_months)}
      </p>

      {progress.overdueCount > 0 && (
        <Alert tone="error" className="mt-6 max-w-2xl" title={`${progress.overdueCount} EMI${progress.overdueCount > 1 ? "s" : ""} overdue`}>
          Pay overdue EMIs first. Late payments are reported to credit bureaus and lower your score.
        </Alert>
      )}
      {warning && warning.risk_band !== "low" && loan.status === "active" && (
        <Alert tone="warning" className="mt-6 max-w-2xl" title={`Early warning: ${warning.risk_band} chance of missing EMI ${warning.month_no}`}>
          <p>
            Our model puts it at {Math.round(Number(warning.miss_prob) * 100)}%
            {warning.factors.length > 0 && `, mainly because: ${warning.factors.map((f) => EW_FACTOR_LABELS[f.feature]?.toLowerCase() ?? f.feature).join("; ")}`}.
          </p>
          <p className="mt-2">
            If money is tight, talk to the lender early about restructuring or a longer tenure.{" "}
            <a href="/assistant" className="font-medium underline">
              Ask the assistant for a plan
            </a>
            .
          </p>
          <p className="mt-2 text-xs">AI-generated, for guidance only.</p>
        </Alert>
      )}
      {loan.status === "closed" && (
        <Alert tone="success" className="mt-6 max-w-2xl" title="Loan closed">
          Every EMI is paid. Ask your lender for a no-dues certificate.
        </Alert>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section className="grid content-start gap-6">
          <div className="flex flex-wrap items-center gap-6 rounded-xl border border-line bg-surface p-6">
            <ProgressRing pct={progress.pct} label={`${progress.pct}% of the principal repaid`} />
            <dl className="grid gap-2 text-sm">
              <div>
                <dt className="text-muted-foreground">Principal repaid</dt>
                <dd className="font-medium tabular-nums">{money(progress.principalRepaid)} of {money(progress.amount)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">EMIs paid</dt>
                <dd className="font-medium tabular-nums">
                  {progress.paidCount} of {rows.length}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Total interest over the loan</dt>
                <dd className="font-medium tabular-nums">{money(totalInterest)}</dd>
              </div>
            </dl>
          </div>

          {progress.next && loan.status === "active" && (
            <div className="rounded-xl border border-line bg-surface p-6">
              <h2 className="text-lg font-semibold">Next EMI</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                EMI {progress.next.month_no} · due {date(progress.next.due_date)}
              </p>
              <div className="mt-4">
                <PayEmiButton applicationId={loan.id} amount={progress.nextDue} monthNo={progress.next.month_no} />
              </div>
            </div>
          )}

          {quote && (
            <div className="rounded-xl border border-line bg-surface p-6">
              <h2 className="text-lg font-semibold">Foreclosure quote</h2>
              <p className="mt-1 text-sm text-muted-foreground">To close the loan today ({date(today)}).</p>
              <dl className="mt-4 grid gap-2 text-sm">
                <QuoteRow label="Outstanding principal" value={money(quote.principalOutstanding)} />
                <QuoteRow label="Interest since the last due date" value={money(quote.accruedInterest)} />
                {quote.overdueAmount > 0 && <QuoteRow label="EMIs due or overdue" value={money(quote.overdueAmount)} />}
                <QuoteRow label={`Foreclosure charge (${quote.chargePct}%)`} value={money(quote.charge)} />
                <div className="flex justify-between border-t border-line pt-2 font-semibold">
                  <dt>Total to close</dt>
                  <dd className="tabular-nums">{money(quote.total)}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-muted-foreground">
                {loan.rate_type === "floating"
                  ? "RBI rules: no foreclosure charge on floating-rate loans to individuals."
                  : "Fixed-rate loan: a 4% charge is assumed here; your lender's terms decide."}{" "}
                Saves about {money(Math.max(0, quote.remainingInterestSaved))} of future interest.
              </p>
            </div>
          )}

          {loan.status === "active" && (
            <div className="rounded-xl border border-line bg-surface p-6">
              <h2 className="text-lg font-semibold">Part-payment simulator</h2>
              <div className="mt-4">
                <PrepaymentSimulator
                  amount={Number(loan.amount)}
                  rate={Number(loan.rate)}
                  months={loan.tenure_months}
                  paidMonths={progress.paidCount}
                  outstanding={quote?.principalOutstanding ?? Number(loan.amount)}
                  chargePct={loan.rate_type === "floating" ? 0 : 2}
                />
              </div>
            </div>
          )}
        </section>

        <section className="min-w-0">
          <h2 className="text-xl font-semibold">Schedule</h2>
          <div className="mt-4 max-h-[42rem] overflow-auto rounded-xl border border-line">
            <table className="w-full text-sm">
              <caption className="sr-only">EMI schedule: due date, EMI, principal, interest, balance and status</caption>
              <thead className="sticky top-0 bg-rail text-left">
                <tr>
                  <th scope="col" className="px-3 py-2">#</th>
                  <th scope="col" className="px-3 py-2">Due</th>
                  <th scope="col" className="px-3 py-2 text-right">EMI</th>
                  <th scope="col" className="hidden px-3 py-2 text-right sm:table-cell">Principal</th>
                  <th scope="col" className="hidden px-3 py-2 text-right sm:table-cell">Interest</th>
                  <th scope="col" className="hidden px-3 py-2 text-right md:table-cell">Balance</th>
                  <th scope="col" className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const s = STATUS[r.status] ?? STATUS.upcoming!;
                  return (
                    <tr key={r.id} className="border-t border-line">
                      <th scope="row" className="px-3 py-2 font-normal tabular-nums">{r.month_no}</th>
                      <td className="px-3 py-2 whitespace-nowrap">{date(r.due_date)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(r.emi)}</td>
                      <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{money(r.principal)}</td>
                      <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{money(r.interest)}</td>
                      <td className="hidden px-3 py-2 text-right tabular-nums md:table-cell">{money(r.closing_balance)}</td>
                      <td className={cn("px-3 py-2 whitespace-nowrap", s.className)}>{s.label}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </Container>
  );
}

function QuoteRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
