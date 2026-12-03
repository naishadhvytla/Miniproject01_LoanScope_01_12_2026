import "server-only";
import { sql, sqlOne } from "@/lib/db";

export type Kpis = Awaited<ReturnType<typeof getKpis>>;

/** Aggregate numbers for the admin overview. No personal data. */
export async function getKpis() {
  const [counts, eligibility, byStatus, risk, collection, lastJob, queues] = await Promise.all([
    sqlOne<{ users: number; customers: number; reports: number; reports_30d: number }>(
      `select (select count(*)::int from public.profiles) as users,
              (select count(*)::int from public.profiles where role = 'customer') as customers,
              (select count(*)::int from public.credit_reports where status in ('analysed', 'expired')) as reports,
              (select count(*)::int from public.credit_reports where status in ('analysed', 'expired') and created_at > now() - interval '30 days') as reports_30d`,
    ),
    sqlOne<{ total: number; eligible: number }>(
      `select count(*)::int as total, count(*) filter (where status in ('eligible', 'conditionally_eligible'))::int as eligible
         from public.eligibility_assessments`,
    ),
    sql<{ status: string; n: number }>("select status, count(*)::int as n from public.loan_applications where status <> 'draft' group by status order by status"),
    sql<{ band: string; n: number; outstanding: number }>(
      `select coalesce(p.risk_band, 'unknown') as band, count(*)::int as n,
              coalesce(sum((select sum(s.emi - s.paid_amount) from public.repayment_schedules s where s.application_id = a.id)), 0)::float8 as outstanding
         from public.loan_applications a
         left join public.predictions p on p.assessment_id = a.assessment_id
        where a.status in ('active', 'disbursed') group by 1`,
    ),
    sqlOne<{ due: number; collected: number; overdue_count: number }>(
      `select coalesce(sum(emi), 0)::float8 as due, coalesce(sum(least(paid_amount, emi)), 0)::float8 as collected,
              count(*) filter (where status = 'overdue')::int as overdue_count
         from public.repayment_schedules where due_date <= app.today_ist()`,
    ),
    sqlOne<{ trigger: string; started_at: string; finished_at: string | null; ok: boolean | null; result: Record<string, number> | null }>(
      "select trigger, started_at, finished_at, ok, result from public.job_runs where job = 'daily' order by started_at desc limit 1",
    ),
    sqlOne<{ applications: number; reports: number; tickets: number }>(
      `select (select count(*)::int from public.loan_applications where status in ('submitted', 'under_review')) as applications,
              (select count(*)::int from public.credit_reports where status = 'needs_review') as reports,
              (select count(*)::int from public.support_tickets where status in ('open', 'in_progress')) as tickets`,
    ),
  ]);
  const statusCount = Object.fromEntries(byStatus.map((r) => [r.status, r.n]));
  const approvedish = ["approved", "disbursed", "active", "closed"].reduce((s, k) => s + (statusCount[k] ?? 0), 0);
  const decided = approvedish + (statusCount.rejected ?? 0);
  return {
    users: counts?.users ?? 0,
    customers: counts?.customers ?? 0,
    reports: counts?.reports ?? 0,
    reports30d: counts?.reports_30d ?? 0,
    assessments: eligibility?.total ?? 0,
    eligibilityRate: eligibility?.total ? eligibility.eligible / eligibility.total : null,
    applicationsByStatus: byStatus,
    approvalRate: decided ? approvedish / decided : null,
    riskMix: risk,
    collectionRate: collection?.due ? collection.collected / collection.due : null,
    overdueInstalments: collection?.overdue_count ?? 0,
    lastJob,
    queues: queues ?? { applications: 0, reports: 0, tickets: 0 },
  };
}
