import type { Metadata } from "next";
import Link from "next/link";
import { Lock } from "lucide-react";
import { CheckEligibilityButton } from "@/components/eligibility/check-button";
import { RiskLabel, StatusBadge } from "@/components/eligibility/status-badge";
import { Container } from "@/components/layout/container";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { getAssessmentGate, getOverview, recommended, type AssessmentView } from "@/lib/eligibility/queries";
import { formatINR } from "@/lib/format/inr";
import { daysLeft } from "@/lib/reports/queries";

export const metadata: Metadata = { title: "Your eligibility", robots: { index: false } };

export default async function EligibilityPage() {
  const user = await requireUser("/eligibility");
  const gate = await getAssessmentGate(user.id);

  if (!gate.profileComplete || !gate.reportId) {
    return (
      <Container className="py-10 md:py-14">
        <h1 className="text-3xl font-semibold sm:text-4xl">Your eligibility</h1>
        <div className="mt-8 max-w-2xl rounded-xl border border-line bg-surface p-6 sm:p-8">
          <Lock className="size-8 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-4 text-xl font-semibold">Eligibility is locked</h2>
          <p className="mt-2 text-muted-foreground">Two things are needed before LoanScope can check lenders&apos; rules for you:</p>
          <ul className="mt-5 grid gap-3">
            <LockItem done={gate.profileComplete} text="A complete profile" href="/profile" action="Complete profile" />
            <LockItem done={Boolean(gate.reportId)} text="A credit report from the last 90 days, analysed" href="/credit-report/upload" action="Upload credit report" />
          </ul>
        </div>
      </Container>
    );
  }

  const views = await getOverview(user.id, gate.reportId);
  const days = daysLeft(gate.reportExpiresAt);
  const eligible = views.filter((v) => v.status === "eligible");
  const conditional = views.filter((v) => v.status === "conditionally_eligible");
  const notEligible = views.filter((v) => v.status === "not_eligible");
  const picks = recommended(views);

  return (
    <Container className="py-10 md:py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold sm:text-4xl">Your eligibility</h1>
          <p className="mt-2 text-muted-foreground">
            Indicative results from lenders&apos; rules and our models. Checking here does not affect your credit score.
            {days !== null && ` Valid for ${days} more ${days === 1 ? "day" : "days"} (until your report expires).`}
          </p>
        </div>
        {views.length > 0 && <CheckEligibilityButton label="Check again" variant="secondary" />}
      </div>

      {views.length === 0 ? (
        <div className="mt-8 max-w-2xl rounded-xl border border-line bg-surface p-6 sm:p-8">
          <h2 className="text-xl font-semibold">Ready when you are</h2>
          <p className="mt-2 mb-6 text-muted-foreground">We&apos;ll check every loan in the catalogue against your profile and credit report. It takes a few seconds.</p>
          <CheckEligibilityButton />
        </div>
      ) : (
        <>
          <dl className="mt-8 grid grid-cols-3 gap-3 sm:max-w-xl">
            <Stat label="Eligible" value={eligible.length} />
            <Stat label="With changes" value={conditional.length} />
            <Stat label="Not now" value={notEligible.length} />
          </dl>

          {picks.length > 0 && (
            <section aria-labelledby="recommended" className="mt-10">
              <h2 id="recommended" className="text-xl font-semibold">Recommended for you</h2>
              <ul className="relative mt-4 flex snap-x gap-4 overflow-x-auto pb-3">
                {picks.map((v) => (
                  <li key={v.id} className="w-72 shrink-0 snap-start">
                    <ProductCard view={v} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Group title="Eligible" views={eligible} />
          <Group title="Eligible with changes" views={conditional} />
          <Group title="Not eligible right now" views={notEligible} />
        </>
      )}
    </Container>
  );
}

function LockItem({ done, text, href, action }: { done: boolean; text: string; href: string; action: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-4">
      <span className={done ? "text-muted-foreground line-through" : "font-medium"}>{text}</span>
      {done ? (
        <span className="text-sm text-accent">Done</span>
      ) : (
        <Link href={href} className={buttonVariants({ size: "sm" })}>
          {action}
        </Link>
      )}
    </li>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-display text-3xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Group({ title, views }: { title: string; views: AssessmentView[] }) {
  if (views.length === 0) return null;
  return (
    <section className="mt-12">
      <h2 className="text-xl font-semibold">
        {title} <span className="text-muted-foreground">({views.length})</span>
      </h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {views.map((v) => (
          <li key={v.id}>
            <ProductCard view={v} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProductCard({ view }: { view: AssessmentView }) {
  const p = view.prediction;
  return (
    <Link
      href={`/eligibility/${view.product.slug}`}
      className="flex h-full flex-col rounded-xl border border-line bg-surface p-5 transition-colors hover:border-accent"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{view.product.categoryName}</p>
          <h3 className="mt-0.5 font-sans font-semibold">{view.product.name}</h3>
        </div>
        <StatusBadge status={view.status} />
      </div>
      {p ? (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Approval chance</dt>
          <dd className="text-right font-medium tabular-nums">{Math.round(p.approvalProb * 100)}%</dd>
          <dt className="text-muted-foreground">Safe amount</dt>
          <dd className="text-right font-medium tabular-nums">{formatINR(p.maxSafeAmount)}</dd>
          <dt className="text-muted-foreground">Likely rate</dt>
          <dd className="text-right font-medium tabular-nums">{p.rate.toFixed(2)}%</dd>
          <dt className="text-muted-foreground">Risk</dt>
          <dd className="text-right">
            <RiskLabel band={p.riskBand} />
          </dd>
        </dl>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">{view.failedRules[0]?.message ?? "Rules not met."}</p>
      )}
      <span className="mt-auto pt-4 text-sm font-medium text-accent">See details</span>
    </Link>
  );
}
