import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApplyStepper } from "@/components/applications/apply-stepper";
import { StatusBadge } from "@/components/eligibility/status-badge";
import { Container } from "@/components/layout/container";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { getProduct } from "@/lib/catalogue/queries";
import { getAssessmentGate, getLatestForProduct } from "@/lib/eligibility/queries";
import { sqlOne } from "@/lib/db";

export const metadata: Metadata = { title: "Apply", robots: { index: false } };

type Props = { params: Promise<{ slug: string }> };

export default async function ApplyPage({ params }: Props) {
  const { slug } = await params;
  const user = await requireUser(`/apply/${slug}`);
  const product = await getProduct(slug);
  if (!product || product.kind !== "product" || !product.rules) notFound();
  const gate = await getAssessmentGate(user.id);
  if (!gate.profileComplete || !gate.reportId) redirect("/eligibility");
  const view = await getLatestForProduct(user.id, gate.reportId, slug);
  const rules = product.rules;

  if (!view || view.status !== "eligible" || !view.prediction) {
    return (
      <Container className="py-10 md:py-14">
        <Breadcrumbs items={[{ href: "/eligibility", label: "Eligibility" }, { href: `/eligibility/${slug}`, label: product.name }, { label: "Apply" }]} />
        <h1 className="mt-4 text-3xl font-semibold">Apply for {product.name}</h1>
        <div className="mt-8 max-w-2xl rounded-xl border border-line bg-surface p-6">
          {view && <StatusBadge status={view.status} />}
          <p className="mt-3 text-muted-foreground">
            You can apply once your latest check for this loan says &quot;Eligible&quot;. See what would help, or try a different amount.
          </p>
          <Link href={`/eligibility/${slug}`} className={`${buttonVariants()} mt-6`}>
            See eligibility details
          </Link>
        </div>
      </Container>
    );
  }

  const draft = await sqlOne<{ amount: number; tenure_months: number; purpose: string | null; co_applicant: unknown; collateral: unknown }>(
    `select a.amount, a.tenure_months, a.purpose, a.co_applicant, a.collateral
       from public.loan_applications a join public.loan_products p on p.id = a.product_id
      where a.user_id = $1 and a.status = 'draft' and p.slug = $2
      order by a.created_at desc limit 1`,
    [user.id, slug],
  );
  const p = view.prediction;
  const defaults = {
    amount: Number(draft?.amount ?? p.askedAmount ?? p.recommendedAmount ?? rules.min_amount),
    tenure: draft?.tenure_months ?? p.askedTenure ?? p.recommendedTenure ?? rules.min_tenure_months,
    purpose: draft?.purpose?.split(":")[0],
    coApplicant: (draft?.co_applicant as never) ?? null,
    collateral: (draft?.collateral as never) ?? null,
  };

  return (
    <Container className="py-10 md:py-14">
      <Breadcrumbs items={[{ href: "/eligibility", label: "Eligibility" }, { href: `/eligibility/${slug}`, label: product.name }, { label: "Apply" }]} />
      <h1 className="mt-4 text-3xl font-semibold">Apply for {product.name}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Your answers are checked again when you submit, so the result always matches your current profile and report.
      </p>
      <div className="mt-8 max-w-3xl rounded-xl border border-line bg-surface p-5 sm:p-8">
        <ApplyStepper
          slug={slug}
          productName={product.name}
          minAmount={rules.min_amount}
          maxAmount={rules.max_amount}
          safeAmount={p.maxSafeAmount}
          minTenure={rules.min_tenure_months}
          maxTenure={rules.max_tenure_months}
          rate={Math.min(rules.base_rate_max, Math.max(rules.base_rate_min, p.rate))}
          feePct={rules.processing_fee_pct}
          secured={rules.secured}
          collateralType={rules.collateral_type}
          maxLtv={rules.max_ltv}
          ltvSlabs={rules.ltv_slabs}
          defaults={defaults}
        />
      </div>
    </Container>
  );
}
