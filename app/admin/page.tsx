import type { Metadata } from "next";
import Link from "next/link";
import { ApiForm } from "@/components/admin/api-form";
import { InsightsPanel } from "@/components/admin/insights-panel";
import { APPLICATION_STATUS } from "@/components/applications/status";
import { getKpis } from "@/lib/admin/kpis";
import { llmConfigured } from "@/lib/ai/llm";
import { getMyProfile } from "@/lib/auth/session";
import { formatCompactINR, formatNumberIN, formatRatioPercent } from "@/lib/format/inr";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

const pct = (v: number | null) => (v == null ? "—" : formatRatioPercent(v));
const BAND_STYLE: Record<string, string> = { low: "bg-success", medium: "bg-gold", high: "bg-danger", unknown: "bg-line-strong" };

export default async function AdminOverviewPage() {
  const [k, profile] = await Promise.all([getKpis(), getMyProfile()]);
  const isAdmin = profile?.role === "admin";
  const activeLoans = k.riskMix.reduce((s, r) => s + r.n, 0);
  const totalApps = k.applicationsByStatus.reduce((s, r) => s + r.n, 0);

  return (
    <div className="grid gap-10">
      <section aria-labelledby="queues">
        <h1 id="queues" className="text-2xl font-semibold">Overview</h1>
        <dl className="mt-6 grid gap-4 sm:grid-cols-3">
          <Kpi label="Applications to review" value={k.queues.applications} href="/admin/applications" />
          <Kpi label="Reports needing review" value={k.queues.reports} href="/admin/reports" />
          <Kpi label="Open support tickets" value={k.queues.tickets} href="/admin/support" />
        </dl>
      </section>

      <section aria-labelledby="platform">
        <h2 id="platform" className="text-lg font-semibold">Platform</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi label="Users" value={formatNumberIN(k.users)} note={`${formatNumberIN(k.customers)} customers`} />
          <Kpi label="Reports analysed" value={formatNumberIN(k.reports)} note={`${formatNumberIN(k.reports30d)} in the last 30 days`} />
          <Kpi label="Eligibility rate" value={pct(k.eligibilityRate)} note={`of ${formatNumberIN(k.assessments)} checks`} />
          <Kpi label="Approval rate" value={pct(k.approvalRate)} note="of decided applications" />
        </dl>
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="by-status" className="rounded-xl border border-line bg-surface p-5">
          <h2 id="by-status" className="font-semibold">Applications by status</h2>
          {totalApps === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">No applications yet.</p>
          ) : (
            <ul className="mt-4 grid gap-2 text-sm">
              {k.applicationsByStatus.map((r) => (
                <li key={r.status} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-3">
                  <span>{APPLICATION_STATUS[r.status]?.label ?? r.status}</span>
                  <span className="h-2 rounded-full bg-muted" aria-hidden="true">
                    <span className="block h-2 rounded-full bg-accent" style={{ width: `${(r.n / totalApps) * 100}%` }} />
                  </span>
                  <span className="text-right tabular-nums">{r.n}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="portfolio" className="rounded-xl border border-line bg-surface p-5">
          <h2 id="portfolio" className="font-semibold">Active portfolio</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-muted-foreground">EMI collection rate</dt>
              <dd className="text-xl font-semibold tabular-nums">{pct(k.collectionRate)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Overdue instalments</dt>
              <dd className="text-xl font-semibold tabular-nums">{k.overdueInstalments}</dd>
            </div>
          </dl>
          <h3 className="mt-5 text-sm font-medium">Default-risk mix ({activeLoans} active {activeLoans === 1 ? "loan" : "loans"})</h3>
          {activeLoans === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No active loans yet.</p>
          ) : (
            <>
              <div className="mt-2 flex h-3 overflow-hidden rounded-full" aria-hidden="true">
                {k.riskMix.map((r) => (
                  <span key={r.band} className={BAND_STYLE[r.band] ?? "bg-line-strong"} style={{ width: `${(r.n / activeLoans) * 100}%` }} />
                ))}
              </div>
              <ul className="mt-3 grid gap-1 text-sm">
                {k.riskMix.map((r) => (
                  <li key={r.band} className="flex justify-between">
                    <span className="capitalize">{r.band} risk</span>
                    <span className="tabular-nums">
                      {r.n} {r.n === 1 ? "loan" : "loans"} · {formatCompactINR(r.outstanding)} outstanding
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <section aria-labelledby="jobs" className="rounded-xl border border-line bg-surface p-5">
        <h2 id="jobs" className="font-semibold">Daily repayment job</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {k.lastJob ? (
            <>
              Last run {new Date(k.lastJob.started_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} ({k.lastJob.trigger}):{" "}
              {k.lastJob.ok === false ? "failed" : k.lastJob.finished_at ? "finished" : "running"}
              {k.lastJob.result && Object.keys(k.lastJob.result).length > 0 && (
                <> · {Object.entries(k.lastJob.result).map(([key, v]) => `${key.replaceAll("_", " ")}: ${v}`).join(", ")}</>
              )}
            </>
          ) : (
            "The job has not run yet."
          )}
        </p>
        {isAdmin && (
          <ApiForm action="/api/admin/jobs" submitLabel="Run now" busyLabel="Running…" successText="Done." variant="secondary" className="mt-4" />
        )}
      </section>

      {isAdmin && (
        <section aria-labelledby="ai" className="rounded-xl border border-line bg-surface p-5">
          <h2 id="ai" className="mb-3 font-semibold">AI portfolio insights</h2>
          <InsightsPanel enabled={llmConfigured()} />
        </section>
      )}
    </div>
  );
}

function Kpi({ label, value, note, href }: { label: string; value: number | string; note?: string; href?: string }) {
  return (
    <div className={`relative rounded-xl border border-line bg-surface p-5 ${href ? "hover:border-accent" : ""}`}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-display text-3xl font-semibold tabular-nums">
        {href ? (
          <Link href={href} className="after:absolute after:inset-0" aria-label={`${label}: ${value}`}>
            {value}
          </Link>
        ) : (
          value
        )}
      </dd>
      {note && <dd className="mt-1 text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}
