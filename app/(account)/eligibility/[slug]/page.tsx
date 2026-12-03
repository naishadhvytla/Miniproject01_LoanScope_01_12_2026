import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AssessForm } from "@/components/eligibility/assess-form";
import { CheckEligibilityButton } from "@/components/eligibility/check-button";
import { FactorBars } from "@/components/eligibility/factor-bars";
import { RiskLabel, StatusBadge } from "@/components/eligibility/status-badge";
import { Container } from "@/components/layout/container";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { getProduct } from "@/lib/catalogue/queries";
import { describeChanges } from "@/lib/eligibility/decision";
import { getAssessmentGate, getLatestForProduct } from "@/lib/eligibility/queries";
import { emi } from "@/lib/finance/emi";
import { formatINR, formatTenure } from "@/lib/format/inr";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(slug);
  return { title: product ? `Eligibility: ${product.name}` : "Eligibility", robots: { index: false } };
}

export default async function ProductEligibilityPage({ params }: Props) {
  const { slug } = await params;
  const user = await requireUser(`/eligibility/${slug}`);
  const product = await getProduct(slug);
  if (!product || product.kind !== "product" || !product.rules) notFound();
  const gate = await getAssessmentGate(user.id);
  if (!gate.profileComplete || !gate.reportId) redirect("/eligibility");

  const view = await getLatestForProduct(user.id, gate.reportId, slug);
  const rules = product.rules;
  const p = view?.prediction ?? null;
  const amount = p?.askedAmount ?? p?.recommendedAmount ?? rules.min_amount;
  const tenure = p?.askedTenure ?? p?.recommendedTenure ?? rules.min_tenure_months;

  return (
    <Container className="py-10 md:py-14">
      <Breadcrumbs items={[{ href: "/eligibility", label: "Eligibility" }, { label: product.name }]} />
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <h1 className="text-3xl font-semibold sm:text-4xl">{product.name}</h1>
        {view && <StatusBadge status={view.status} className="text-sm" />}
      </div>

      {!view ? (
        <div className="mt-8 max-w-2xl rounded-xl border border-line bg-surface p-6">
          <p className="mb-5 text-muted-foreground">This loan has not been checked against your latest report yet.</p>
          <CheckEligibilityButton />
        </div>
      ) : (
        <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="grid min-w-0 content-start gap-10">
            {p?.narrative && <p className="text-lg leading-relaxed">{p.narrative}</p>}

            {view.failedRules.length > 0 && (
              <section>
                <h2 className="text-xl font-semibold">Rules you don&apos;t meet yet</h2>
                <ul className="mt-4 grid gap-3">
                  {view.failedRules.map((r) => (
                    <li key={r.rule} className="rounded-lg border border-line bg-surface p-4">
                      <p className="font-medium">{r.message}</p>
                      {(r.required || r.actual) && (
                        <p className="mt-1 text-sm text-muted-foreground">
                          {r.required && <>Needed: {r.required}. </>}
                          {r.actual && <>You: {r.actual}.</>}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {p && (
              <section>
                <h2 className="text-xl font-semibold">Why this result</h2>
                <p className="mt-1 mb-6 text-sm text-muted-foreground">The factors that moved the approval estimate most for you.</p>
                <FactorBars positive={p.positive} negative={p.negative} />
              </section>
            )}

            {(view.conditions.length > 0 || (p && p.counterfactuals.length > 0)) && (
              <section>
                <h2 className="text-xl font-semibold">What would help</h2>
                <ul className="mt-4 grid gap-3">
                  {view.conditions.map((c, i) => (
                    <li key={`c${i}`} className="rounded-lg border border-line bg-surface p-4">{c.text}</li>
                  ))}
                  {view.conditions.length === 0 &&
                    p?.counterfactuals.map((cf, i) => (
                      <li key={`cf${i}`} className="rounded-lg border border-line bg-surface p-4">
                        {describeChanges(cf.changes)} (approval chance about {Math.round(cf.approval_prob * 100)}%).
                      </li>
                    ))}
                </ul>
              </section>
            )}
          </div>

          <aside className="grid content-start gap-6">
            {p && (
              <dl className="grid grid-cols-2 gap-3">
                <Metric label="Approval chance" value={`${Math.round(p.approvalProb * 100)}%`} />
                <Metric label="Risk" value={<RiskLabel band={p.riskBand} />} />
                <Metric label="Safe amount" value={formatINR(p.maxSafeAmount)} />
                <Metric label="Likely rate" value={`${p.rate.toFixed(2)}%`} />
                {p.askedAmount !== null && p.askedTenure !== null && (
                  <Metric
                    label={`EMI for ${formatINR(p.askedAmount)} over ${formatTenure(p.askedTenure)}`}
                    value={formatINR(Math.round(emi(p.askedAmount, p.rate, p.askedTenure)))}
                    wide
                  />
                )}
              </dl>
            )}
            <section className="rounded-xl border border-line bg-surface p-5">
              <h2 className="font-sans text-base font-semibold">Try a different amount</h2>
              <p className="mt-1 mb-4 text-sm text-muted-foreground">We&apos;ll re-check this loan and suggest changes that would help.</p>
              <AssessForm
                slug={slug}
                minAmount={rules.min_amount}
                maxAmount={rules.max_amount}
                minTenure={rules.min_tenure_months}
                maxTenure={rules.max_tenure_months}
                defaultAmount={Math.min(Math.max(amount, rules.min_amount), rules.max_amount)}
                defaultTenure={Math.min(Math.max(tenure, rules.min_tenure_months), rules.max_tenure_months)}
              />
            </section>
            {view.status === "eligible" && (
              <Link href={`/apply/${slug}`} className={buttonVariants({ size: "lg" })}>
                Apply for this loan
              </Link>
            )}
            <p className="text-xs text-muted-foreground">
              Indicative only. LoanScope is not a lender; the final decision is the lender&apos;s. Model {p?.modelVersion ?? "rules"}.
            </p>
          </aside>
        </div>
      )}
    </Container>
  );
}

function Metric({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`rounded-xl border border-line bg-surface p-4 ${wide ? "col-span-2" : ""}`}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-display text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
