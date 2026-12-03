import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, FileText, Lightbulb, Wallet } from "lucide-react";
import { RiskLabel, StatusBadge } from "@/components/eligibility/status-badge";
import { Container } from "@/components/layout/container";
import { ScoreGauge } from "@/components/reports/score-gauge";
import { buttonVariants } from "@/components/ui/button";
import { getMyProfile, requireUser } from "@/lib/auth/session";
import { getAssessmentGate, getOverview, recommended } from "@/lib/eligibility/queries";
import { formatINR } from "@/lib/format/inr";
import { daysLeft } from "@/lib/reports/queries";
import type { ReportInsights } from "@/lib/reports/types";
import { sql, sqlOne } from "@/lib/db";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false } };

const ACTIVE = ["approved", "disbursed", "active"];

export default async function DashboardPage() {
  const user = await requireUser("/dashboard");
  const profile = await getMyProfile();
  const gate = await getAssessmentGate(user.id);
  const [report, loans] = await Promise.all([
    sqlOne<{ id: string; status: string; credit_score: number | null; score_note: string | null; expires_at: string | null; report_date: string | null; insights: ReportInsights | null }>(
      `select r.id, r.status, r.credit_score, r.score_note, r.expires_at, r.report_date, d.insights
         from public.credit_reports r left join public.credit_report_data d on d.report_id = r.id
        where r.user_id = $1 and r.status in ('analysed', 'expired', 'needs_review', 'processing', 'uploaded')
        order by r.created_at desc limit 1`,
      [user.id],
    ),
    sql<{ id: string; reference_no: string; status: string; amount: number; emi: number; product_name: string }>(
      `select a.id, a.reference_no, a.status, a.amount, a.emi, p.name as product_name
         from public.loan_applications a join public.loan_products p on p.id = a.product_id
        where a.user_id = $1 order by a.created_at desc limit 10`,
      [user.id],
    ),
  ]);
  const views = gate.reportId && gate.profileComplete ? await getOverview(user.id, gate.reportId) : [];
  const eligibleCount = views.filter((v) => v.status === "eligible").length;
  const picks = recommended(views, 3);
  const activeLoans = loans.filter((l) => ACTIVE.includes(l.status));
  const nextEmi = activeLoans.length
    ? await sqlOne<{ due_date: string; emi: number; status: string; application_id: string }>(
        `select due_date, emi, status, application_id from public.repayment_schedules
          where application_id = any($1) and status <> 'paid' order by due_date limit 1`,
        [activeLoans.map((l) => l.id)],
      )
    : null;

  const insights: ReportInsights = report?.insights ?? {};
  const tips = (insights.improvement_plan ?? []).slice(0, 3);
  const days = report?.status === "analysed" ? daysLeft(report.expires_at) : null;
  const firstName = profile?.full_name?.split(" ")[0];

  return (
    <Container className="py-10 md:py-14">
      <h1 className="text-3xl font-semibold sm:text-4xl">{firstName ? `Hello, ${firstName}` : "Your dashboard"}</h1>
      <p className="mt-2 text-muted-foreground">Your credit, eligibility and loans in one place.</p>

      {!gate.profileComplete && (
        <p className="mt-6 rounded-lg border border-gold/40 bg-gold-soft p-4 text-sm">
          Your profile is {profile?.completeness ?? 0}% complete.{" "}
          <Link href="/profile" className="font-medium text-accent underline">
            Finish it
          </Link>{" "}
          to unlock eligibility.
        </p>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <Card title="Credit score" icon={<FileText className="size-5" aria-hidden="true" />}>
          {report ? (
            <div className="grid justify-items-center gap-3">
              <ScoreGauge score={report.credit_score} note={report.score_note} />
              {days !== null ? (
                <p className="text-sm text-muted-foreground">
                  Report valid for <strong className="text-foreground">{days}</strong> more {days === 1 ? "day" : "days"}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">Report status: {report.status.replace("_", " ")}</p>
              )}
              <Link href={`/credit-report/${report.id}`} className="text-sm font-medium text-accent">
                View report
              </Link>
            </div>
          ) : (
            <Empty text="Upload your credit report to see your score and what affects it." href="/credit-report/upload" action="Upload report" />
          )}
        </Card>

        <Card title="Eligibility" icon={<Wallet className="size-5" aria-hidden="true" />}>
          {views.length > 0 ? (
            <div className="grid gap-4">
              <p>
                <span className="font-display text-4xl font-semibold tabular-nums">{eligibleCount}</span>{" "}
                <span className="text-muted-foreground">of {views.length} loans you look eligible for</span>
              </p>
              <ul className="grid gap-2">
                {picks.map((v) => (
                  <li key={v.id}>
                    <Link href={`/eligibility/${v.product.slug}`} className="flex items-center justify-between gap-3 rounded-lg border border-line p-3 hover:border-accent">
                      <span className="min-w-0 truncate text-sm font-medium">{v.product.name}</span>
                      <span className="shrink-0 text-sm tabular-nums text-muted-foreground">up to {formatINR(v.prediction!.maxSafeAmount)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Link href="/eligibility" className="text-sm font-medium text-accent">
                See all results
              </Link>
            </div>
          ) : gate.reportId && gate.profileComplete ? (
            <Empty text="Your profile and report are ready. Check which loans you can get." href="/eligibility" action="Check eligibility" />
          ) : (
            <Empty text="Eligibility unlocks once your profile is complete and your report is analysed." href="/eligibility" action="See what's needed" />
          )}
        </Card>

        <Card title="Next EMI" icon={<CalendarClock className="size-5" aria-hidden="true" />}>
          {nextEmi ? (
            <div className="grid gap-2">
              <p className="font-display text-3xl font-semibold tabular-nums">{formatINR(Number(nextEmi.emi))}</p>
              <p className="text-sm text-muted-foreground">
                due {new Date(`${nextEmi.due_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}
              </p>
              <Link href={`/repayments/${nextEmi.application_id}`} className={`${buttonVariants({ size: "sm" })} mt-2 w-fit`}>
                Pay or view schedule
              </Link>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No EMIs due. Active loans and their schedules appear here.</p>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Your loans">
          {loans.length > 0 ? (
            <ul className="divide-y divide-line">
              {loans.slice(0, 5).map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <Link href={`/my-loans/${l.id}`} className="min-w-0">
                    <span className="block font-medium">{l.product_name}</span>
                    <span className="text-sm text-muted-foreground">
                      {l.reference_no} · {formatINR(Number(l.amount))}
                    </span>
                  </Link>
                  <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium capitalize">{l.status.replace("_", " ")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No applications yet. When you apply for a loan, its progress shows here.</p>
          )}
        </Card>

        <Card title="Tips to improve" icon={<Lightbulb className="size-5" aria-hidden="true" />}>
          {tips.length > 0 ? (
            <ol className="grid gap-3">
              {tips.map((t) => (
                <li key={t.priority} className="rounded-lg border border-line p-3">
                  <p className="font-medium">{t.action}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{t.why}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">Personal tips appear after your credit report is analysed.</p>
          )}
        </Card>
      </div>

      {picks[0]?.prediction && (
        <p className="mt-6 text-sm text-muted-foreground">
          Best match right now: <strong className="text-foreground">{picks[0].product.name}</strong> — <StatusBadge status={picks[0].status} />{" "}
          <RiskLabel band={picks[0].prediction.riskBand} />.
        </p>
      )}
    </Container>
  );
}

function Card({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-5 sm:p-6">
      <h2 className="flex items-center gap-2 font-sans text-base font-semibold">
        <span className="text-accent">{icon}</span>
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Empty({ text, href, action }: { text: string; href: string; action: string }) {
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">{text}</p>
      <Link href={href} className={`${buttonVariants({ size: "sm", variant: "secondary" })} w-fit`}>
        {action}
      </Link>
    </div>
  );
}
