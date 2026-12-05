import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApiForm } from "@/components/admin/api-form";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { needsManualFigures, STALLED_MINUTES } from "@/lib/admin/server";
import { requireStaff } from "@/lib/auth/staff";
import { sqlOne } from "@/lib/db";
import { formatINR, formatRatioPercent } from "@/lib/format/inr";
import { getReportDetail } from "@/lib/reports/queries";
import { reportErrorText, reportStatusLabels } from "@/lib/reports/types";

export const metadata: Metadata = { title: "Review report" };
export const dynamic = "force-dynamic";

export default async function ReviewReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const staff = await requireStaff(`/admin/reports/${id}`);
  const detail = await getReportDetail(id, staff.id, { staff: true });
  if (!detail) notFound();
  const { report, features, accounts, enquiries } = detail;
  const extra = await sqlOne<{
    customer: string | null; pan_masked: string | null; has_file: boolean; anomaly_score: number | null; review_notes: string | null;
    reviewer: string | null; reviewed_at: string | null; extracted: { report_date?: string | null; name?: string | null; pan_masked?: string | null } | null;
    overrides: Record<string, unknown> | null;
  }>(
    `select p.full_name as customer, p.pan_masked, exists (select 1 from public.report_files f where f.report_id = r.id) as has_file,
            r.anomaly_score, r.review_notes, rv.full_name as reviewer, r.reviewed_at, d.extracted, d.overrides
       from public.credit_reports r
       left join public.profiles p on p.id = r.user_id
       left join public.profiles rv on rv.id = r.reviewed_by
       left join public.credit_report_data d on d.report_id = r.id
      where r.id = $1`,
    [id],
  );
  const extracted = extra?.extracted ?? {};
  const reading = report.status === "processing" || report.status === "uploaded";
  const stalled = reading && Date.now() - new Date(report.updated_at).getTime() > STALLED_MINUTES * 60_000;
  const pending = report.status === "needs_review" || stalled;
  const manualNeeded = needsManualFigures(Object.keys(features).length ? { derived_features: features } : null);

  return (
    <div>
      <Breadcrumbs items={[{ href: "/admin/reports", label: "Report reviews" }, { label: extra?.customer ?? "Report" }]} />
      <h1 className="mt-3 text-2xl font-semibold">Review credit report</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {extra?.customer ?? "Unnamed customer"} · PAN on profile {extra?.pan_masked ?? "not given"} · uploaded{" "}
        {new Date(report.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
      </p>

      {!pending && reading && (
        <Alert tone="info" className="mt-4" title="Being read">
          The report is being read now. Refresh in a minute; if it is still here after {STALLED_MINUTES} minutes you can read it again or decide by hand.
        </Alert>
      )}
      {!pending && !reading && extra?.reviewed_at && (
        <Alert tone="info" className="mt-4" title={`Reviewed: ${reportStatusLabels[report.status] ?? report.status}`}>
          {extra?.reviewer ?? "An officer"} on {new Date(extra.reviewed_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}. {extra?.review_notes}
        </Alert>
      )}
      {!pending && !reading && !extra?.reviewed_at && (
        <Alert tone={report.status === "rejected" ? "warning" : "info"} className="mt-4" title={`Decided automatically: ${reportStatusLabels[report.status] ?? report.status}`}>
          {report.status === "rejected"
            ? `${reportErrorText[report.error ?? ""] ?? "The report was refused."} The customer was asked to upload it again.`
            : "The automatic checks passed; no review was needed."}
        </Alert>
      )}
      {stalled && (
        <Alert tone="warning" className="mt-4" title="Reading was interrupted">
          This report has been &quot;being read&quot; for over {STALLED_MINUTES} minutes. Read it again, or accept or reject it by hand below.
        </Alert>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <section aria-labelledby="pdf" className="rounded-xl border border-line bg-surface p-4">
          <h2 id="pdf" className="font-semibold">Uploaded PDF</h2>
          {extra?.has_file ? (
            <iframe src={`/api/admin/reports/${id}/file`} title="Uploaded credit report PDF" className="mt-3 h-[70vh] w-full rounded-lg border border-line" />
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">The file is not stored (the customer did not consent to report storage). Review using the extracted data.</p>
          )}
        </section>

        <div className="grid content-start gap-6">
          <section aria-labelledby="extracted" className="rounded-xl border border-line bg-surface p-5">
            <h2 id="extracted" className="font-semibold">Extracted data</h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              <Item label="Bureau" value={report.bureau?.toUpperCase() ?? "—"} />
              <Item label="Source" value={report.source ?? "—"} />
              <Item label="Credit score" value={report.credit_score ?? "—"} />
              <Item label="Report date" value={report.report_date ?? extracted.report_date ?? "Not found"} />
              <Item label="Name on report" value={extracted.name ?? "—"} />
              <Item label="PAN on report" value={extracted.pan_masked ?? "—"} />
              <Item label="Confidence" value={report.confidence == null ? "—" : `${Math.round(Number(report.confidence) * 100)}%`} />
              <Item label="Anomaly score" value={extra?.anomaly_score == null ? "—" : Number(extra.anomaly_score).toFixed(2)} />
              <Item label="Open accounts" value={String(features.active_accounts ?? 0)} />
              <Item label="Outstanding" value={formatINR(Number(features.total_outstanding ?? 0))} />
              <Item label="EMIs a month" value={formatINR(Number(features.total_existing_emi ?? 0))} />
              <Item label="Card usage" value={features.credit_utilisation == null ? "—" : formatRatioPercent(Number(features.credit_utilisation))} />
            </dl>
            <h3 className="mt-5 text-sm font-medium">Flags</h3>
            <ul className="mt-2 grid gap-1 text-sm">
              {report.flags.length === 0 && <li className="text-muted-foreground">None.</li>}
              {report.flags.map((f) => (
                <li key={f.code} className={f.severity === "critical" ? "text-danger" : f.severity === "warning" ? "text-gold-text" : "text-muted-foreground"}>
                  <span className="font-medium uppercase">{f.severity}</span> · {f.message}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-muted-foreground">
              {accounts.length} accounts and {enquiries.length} enquiries extracted.
              {extra?.overrides && Object.keys(extra.overrides).length > 0 && <> Corrected by review: {Object.keys(extra.overrides).join(", ")}.</>}
            </p>
          </section>

          {pending && extra?.has_file && (
            <section aria-labelledby="reread" className="rounded-xl border border-line bg-surface p-5">
              <h2 id="reread" className="font-semibold">Read again</h2>
              <p className="mt-1 text-sm text-muted-foreground">Run the automatic reading on the stored PDF again. Enter the PDF password if it has one (it is not stored).</p>
              <ApiForm action={`/api/admin/reports/${id}/reread`} submitLabel="Read again" busyLabel="Starting…" variant="secondary" successText="Reading started. Refresh in a minute." className="mt-4">
                <Field id="reread_password" label="PDF password" optional>
                  <Input id="reread_password" name="password" type="password" autoComplete="off" />
                </Field>
              </ApiForm>
            </section>
          )}
          {pending && (
            <>
              <section aria-labelledby="accept" className="rounded-xl border border-line bg-surface p-5">
                <h2 id="accept" className="font-semibold">Accept</h2>
                <p className="mt-1 text-sm text-muted-foreground">The report becomes valid for 90 days from its date. Correct the score or date only if the PDF shows a different value.</p>
                <ApiForm action={`/api/admin/reports/${id}/review`} extra={{ action: "accept" }} numbers={["credit_score"]} submitLabel="Accept report" busyLabel="Saving…" className="mt-4">
                  {manualNeeded && <ManualFigures defaults={{ bureau: report.bureau }} />}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field id="credit_score" label="Credit score">
                      <Input id="credit_score" name="credit_score" type="number" min={300} max={900} defaultValue={report.credit_score ?? ""} />
                    </Field>
                    <Field id="report_date" label="Report date">
                      <Input id="report_date" name="report_date" type="date" required defaultValue={report.report_date ?? extracted.report_date ?? ""} />
                    </Field>
                  </div>
                  <Field id="accept_notes" label="Review notes">
                    <textarea id="accept_notes" name="notes" rows={3} required className="rounded-lg border border-line-strong bg-surface p-3 text-sm" />
                  </Field>
                </ApiForm>
              </section>
              <section aria-labelledby="reject" className="rounded-xl border border-danger/30 bg-surface p-5">
                <h2 id="reject" className="font-semibold">Reject</h2>
                <p className="mt-1 text-sm text-muted-foreground">The customer sees this reason and is asked to upload again. The stored file is deleted.</p>
                <ApiForm action={`/api/admin/reports/${id}/review`} extra={{ action: "reject" }} submitLabel="Reject report" variant="secondary" confirmText="Reject this report?" className="mt-4">
                  <Field id="reject_notes" label="Reason for the customer">
                    <textarea id="reject_notes" name="notes" rows={3} required className="rounded-lg border border-line-strong bg-surface p-3 text-sm" />
                  </Field>
                </ApiForm>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const MANUAL_FIELDS: { name: string; label: string; hint?: string; step?: string }[] = [
  { name: "total_accounts", label: "Total accounts" },
  { name: "active_accounts", label: "Active (open) accounts" },
  { name: "secured_accounts", label: "Secured accounts", hint: "Home, car, gold, property loans" },
  { name: "total_outstanding", label: "Total outstanding (₹)", step: "1" },
  { name: "total_existing_emi", label: "Total monthly EMI (₹)", step: "1" },
  { name: "total_overdue", label: "Total overdue (₹)", step: "1" },
  { name: "max_dpd_12m", label: "Highest days past due, last 12 months", hint: "0 if always on time" },
  { name: "max_dpd_24m", label: "Highest days past due, last 24 months" },
  { name: "dpd_30_plus_24m", label: "Months 30+ days late, last 24 months" },
  { name: "written_off_count", label: "Written-off accounts" },
  { name: "settled_count", label: "Settled accounts" },
  { name: "enquiries_6m", label: "Enquiries, last 6 months" },
  { name: "enquiries_12m", label: "Enquiries, last 12 months" },
  { name: "credit_age_months", label: "Age of oldest account (months)" },
];

/** The key figures an officer copies from a PDF the reader could not handle. */
function ManualFigures({ defaults }: { defaults: { bureau: string | null } }) {
  return (
    <fieldset className="grid gap-4 rounded-lg border border-gold/40 bg-gold-soft/40 p-4">
      <legend className="px-1 text-sm font-semibold">Key figures from the PDF</legend>
      <p className="text-sm text-muted-foreground">
        The report could not be read automatically. Copy these from the PDF on the left; eligibility uses them instead. Use 0 where the report shows none.
      </p>
      <Field id="manual_bureau" label="Bureau">
        <select id="manual_bureau" name="manual.bureau" required defaultValue={defaults.bureau ?? ""} className="h-11 rounded-lg border border-line-strong bg-surface px-3 text-sm">
          <option value="" disabled>Choose…</option>
          <option value="cibil">TransUnion CIBIL</option>
          <option value="experian">Experian</option>
          <option value="equifax">Equifax</option>
          <option value="crif">CRIF High Mark</option>
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        {MANUAL_FIELDS.map((f) => (
          <Field key={f.name} id={`manual_${f.name}`} label={f.label} hint={f.hint}>
            <Input id={`manual_${f.name}`} name={`manual.${f.name}`} type="number" min={0} step={f.step ?? "1"} required inputMode="numeric" />
          </Field>
        ))}
        <Field id="manual_credit_utilisation_pct" label="Credit card utilisation (%)" hint="Leave empty if there is no credit card" optional>
          <Input id="manual_credit_utilisation_pct" name="manual.credit_utilisation_pct" type="number" min={0} step="0.1" inputMode="decimal" />
        </Field>
      </div>
    </fieldset>
  );
}

function Item({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}
