import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DecisionForm } from "@/components/admin/decision-form";
import { DisburseButton } from "@/components/admin/disburse-button";
import { APPLICATION_STATUS, ApplicationStatus } from "@/components/applications/status";
import { FactorBars } from "@/components/eligibility/factor-bars";
import { RiskLabel } from "@/components/eligibility/status-badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { purposeLabels } from "@/lib/applications/schema";
import { employmentTypeLabels } from "@/lib/catalogue/rules";
import type { Factor, RiskBand } from "@/lib/eligibility/types";
import { formatINR, formatTenure } from "@/lib/format/inr";
import { ageOn } from "@/lib/profile/schema";
import type { ReportFlag } from "@/lib/reports/types";
import { sql, sqlOne } from "@/lib/db";

export const metadata: Metadata = { title: "Application review" };

type Props = { params: Promise<{ id: string }> };

export default async function ApplicationReviewPage({ params }: Props) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const app = await sqlOne<Record<string, unknown> & {
    id: string; user_id: string; reference_no: string; status: string; amount: number; tenure_months: number; emi: number; rate: number;
    purpose: string | null; co_applicant: unknown; collateral: unknown; assessment_id: string | null; decision_reason: string | null; product: { name: string; slug: string };
  }>(
    `select a.*, json_build_object('name', p.name, 'slug', p.slug) as product
       from public.loan_applications a join public.loan_products p on p.id = a.product_id where a.id = $1`,
    [id],
  );
  if (!app) notFound();

  const [applicant, assessment, history] = await Promise.all([
    sqlOne<{
      full_name: string | null; dob: string | null; email: string | null; phone: string | null; pan_masked: string | null; employment_type: string | null;
      employer_name: string | null; years_in_current_job: number | null; monthly_income: number | null; other_income: number | null; monthly_expenses: number | null;
      existing_emis: number | null; dependants: number | null; residence_type: string | null; city: string | null; state: string | null;
    }>(
      `select full_name, dob, email, phone, pan_masked, employment_type, employer_name, years_in_current_job, monthly_income, other_income,
              monthly_expenses, existing_emis, dependants, residence_type, city, state from public.profiles where id = $1`,
      [app.user_id],
    ),
    app.assessment_id
      ? sqlOne<{ status: string; report_id: string; expires_at: string; predictions: unknown }>(
          `select a.status, a.report_id, a.expires_at,
                  (select row_to_json(x) from (select approval_prob, default_prob, risk_band, max_safe_amount, predicted_rate, shap, narrative, model_version
                     from public.predictions where assessment_id = a.id) x) as predictions
             from public.eligibility_assessments a where a.id = $1`,
          [app.assessment_id],
        )
      : Promise.resolve(null),
    sql<{ id: string; to_status: string; note: string | null; created_at: string }>(
      "select id, to_status, note, created_at from public.application_status_history where application_id = $1 order by created_at",
      [id],
    ),
  ]);
  const report = assessment?.report_id
    ? await sqlOne<{ id: string; bureau: string | null; source: string | null; status: string; report_date: string | null; expires_at: string | null; credit_score: number | null; flags: unknown; confidence: number | null }>(
        "select id, bureau, source, status, report_date, expires_at, credit_score, flags, confidence from public.credit_reports where id = $1",
        [assessment.report_id],
      )
    : null;

  const predRaw = assessment?.predictions as unknown;
  const pred = (Array.isArray(predRaw) ? predRaw[0] : predRaw) as
    | { approval_prob: number; default_prob: number; risk_band: RiskBand; max_safe_amount: number; predicted_rate: number; shap: { positive?: Factor[]; negative?: Factor[] }; narrative: string | null; model_version: string }
    | undefined;
  const product = app.product;
  const flags = ((report?.flags ?? []) as unknown as ReportFlag[]).filter((f) => f.severity !== "info");
  const income = Number(applicant?.monthly_income ?? 0) + Number(applicant?.other_income ?? 0);
  const foir = income > 0 ? (Number(applicant?.existing_emis ?? 0) + Number(app.emi)) / income : null;
  const purposeKey = (app.purpose ?? "").split(":")[0] as keyof typeof purposeLabels;
  const co = app.co_applicant as { name: string; relation: string; monthlyIncome: number } | null;
  const col = app.collateral as { type: string; estimatedValue: number; description?: string } | null;

  return (
    <div>
      <Breadcrumbs items={[{ href: "/admin/applications", label: "Applications" }, { label: app.reference_no }]} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">
          {product.name} · {formatINR(Number(app.amount))}
        </h1>
        <ApplicationStatus status={app.status} className="text-sm" />
      </div>

      <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 content-start gap-8">
          <Panel title="Applicant">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              <Row label="Name" value={applicant?.full_name} />
              <Row label="Age" value={applicant?.dob ? `${ageOn(applicant.dob)} years` : null} />
              <Row label="PAN" value={applicant?.pan_masked} />
              <Row label="Email" value={applicant?.email} />
              <Row label="Mobile" value={applicant?.phone} />
              <Row label="City" value={[applicant?.city, applicant?.state].filter(Boolean).join(", ")} />
              <Row label="Employment" value={applicant?.employment_type ? employmentTypeLabels[applicant.employment_type as keyof typeof employmentTypeLabels] : null} />
              <Row label="Employer" value={applicant?.employer_name} />
              <Row label="Years in job" value={applicant?.years_in_current_job?.toString()} />
              <Row label="Monthly income" value={formatINR(income)} />
              <Row label="Existing EMIs" value={formatINR(Number(applicant?.existing_emis ?? 0))} />
              <Row label="FOIR with this loan" value={foir !== null ? `${Math.round(foir * 100)}%` : null} />
            </dl>
          </Panel>

          <Panel title="Request">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              <Row label="Amount" value={formatINR(Number(app.amount))} />
              <Row label="Tenure" value={formatTenure(app.tenure_months)} />
              <Row label="EMI" value={formatINR(Math.round(Number(app.emi)))} />
              <Row label="Rate" value={`${Number(app.rate).toFixed(2)}%`} />
              <Row label="Purpose" value={purposeLabels[purposeKey] ?? app.purpose} />
              <Row label="Co-applicant" value={co ? `${co.name} (${co.relation}), ${formatINR(co.monthlyIncome)}/month` : "None"} />
              {col && <Row label="Collateral" value={`${col.type.replaceAll("_", " ")}, est. ${formatINR(col.estimatedValue)}`} />}
            </dl>
          </Panel>

          {pred && (
            <Panel title="Model assessment">
              <dl className="mb-6 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
                <Row label="Approval estimate" value={`${Math.round(Number(pred.approval_prob) * 100)}%`} />
                <div>
                  <dt className="text-muted-foreground">Risk (PD {Math.round(Number(pred.default_prob) * 1000) / 10}%)</dt>
                  <dd className="mt-0.5">
                    <RiskLabel band={pred.risk_band} />
                  </dd>
                </div>
                <Row label="Safe amount" value={formatINR(Number(pred.max_safe_amount))} />
                <Row label="Model" value={pred.model_version} />
              </dl>
              {pred.narrative && <p className="mb-6 text-sm">{pred.narrative}</p>}
              <FactorBars positive={pred.shap.positive ?? []} negative={pred.shap.negative ?? []} />
            </Panel>
          )}
        </div>

        <aside className="grid content-start gap-8">
          <Panel title="Decision">
            {["submitted", "under_review"].includes(app.status) ? (
              <DecisionForm id={app.id} status={app.status} />
            ) : (
              <div className="grid gap-4">
                <p className="text-sm">
                  {APPLICATION_STATUS[app.status]?.label}
                  {app.decision_reason && `: ${app.decision_reason}`}
                </p>
                {app.status === "approved" && <DisburseButton id={app.id} />}
              </div>
            )}
          </Panel>

          <Panel title="Credit report">
            {report ? (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                <Row label="Score" value={report.credit_score?.toString() ?? "No score"} />
                <Row label="Bureau" value={`${report.bureau?.toUpperCase() ?? "—"}${report.source === "aggregator" ? " (aggregator)" : ""}`} />
                <Row label="Report date" value={report.report_date} />
                <Row label="Valid until" value={report.expires_at ? new Date(report.expires_at).toLocaleDateString("en-IN") : null} />
                <Row label="Read confidence" value={report.confidence ? `${Math.round(Number(report.confidence) * 100)}%` : null} />
                <Row label="Status" value={report.status} />
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">No report linked.</p>
            )}
            {flags.length > 0 && (
              <ul className="mt-4 grid gap-2 text-sm">
                {flags.map((f) => (
                  <li key={f.code} className="rounded-md bg-gold-soft p-2">
                    {f.message}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="History">
            <ol className="grid gap-2 text-sm">
              {history.map((h) => (
                <li key={h.id}>
                  <span className="font-medium">{APPLICATION_STATUS[h.to_status]?.label ?? h.to_status}</span>{" "}
                  <span className="text-muted-foreground">{new Date(h.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
                </li>
              ))}
            </ol>
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-5">
      <h2 className="font-sans text-base font-semibold">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words font-medium">{value || "—"}</dd>
    </div>
  );
}
