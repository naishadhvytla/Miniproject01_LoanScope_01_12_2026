import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CancelApplicationButton } from "@/components/applications/cancel-button";
import { APPLICATION_STATUS, ApplicationStatus } from "@/components/applications/status";
import { Container } from "@/components/layout/container";
import { Alert } from "@/components/ui/alert";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { purposeLabels } from "@/lib/applications/schema";
import { formatINR, formatTenure } from "@/lib/format/inr";
import { sql, sqlOne } from "@/lib/db";

export const metadata: Metadata = { title: "Loan application", robots: { index: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ submitted?: string }> };

export default async function LoanDetailPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { submitted } = await searchParams;
  const user = await requireUser(`/my-loans/${id}`);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const app = await sqlOne<Record<string, unknown> & { id: string; reference_no: string; status: string; amount: number; tenure_months: number; emi: number; rate: number; apr: number | null; processing_fee: number; purpose: string | null; first_emi_date: string | null; decision_reason: string | null; product: { name: string; slug: string } }>(
    `select a.*, json_build_object('name', p.name, 'slug', p.slug) as product
       from public.loan_applications a join public.loan_products p on p.id = a.product_id
      where a.id = $1 and a.user_id = $2`,
    [id, user.id],
  );
  if (!app) notFound();
  const history = await sql<{ id: string; from_status: string | null; to_status: string; note: string | null; created_at: string }>(
    "select id, from_status, to_status, note, created_at from public.application_status_history where application_id = $1 order by created_at",
    [id],
  );
  const product = app.product as unknown as { name: string; slug: string };
  const purposeKey = (app.purpose ?? "").split(":")[0] as keyof typeof purposeLabels;
  const cancellable = ["draft", "submitted", "under_review"].includes(app.status);
  const hasSchedule = ["disbursed", "active", "closed"].includes(app.status);
  const hasAgreement = ["approved", "disbursed", "active", "closed"].includes(app.status);

  return (
    <Container className="py-10 md:py-14">
      <Breadcrumbs items={[{ href: "/my-loans", label: "My loans" }, { label: app.reference_no }]} />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">{product.name}</h1>
        <ApplicationStatus status={app.status} className="text-sm" />
      </div>
      <p className="mt-1 text-muted-foreground">Reference {app.reference_no}</p>

      {submitted && app.status === "submitted" && (
        <Alert tone="success" className="mt-6 max-w-2xl" title="Application submitted">
          A loan officer will review it. We&apos;ll notify you when there is a decision.
        </Alert>
      )}
      {app.status === "draft" && (
        <Alert tone="info" className="mt-6 max-w-2xl" title="This is a draft">
          <Link href={`/apply/${product.slug}`} className="font-medium text-accent underline">
            Continue your application
          </Link>
        </Alert>
      )}
      {app.decision_reason && ["approved", "rejected"].includes(app.status) && (
        <Alert tone={app.status === "approved" ? "success" : "warning"} className="mt-6 max-w-2xl" title={app.status === "approved" ? "Approved" : "Not approved"}>
          {app.decision_reason}
        </Alert>
      )}

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section>
          <h2 className="text-xl font-semibold">Loan details</h2>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Item label="Amount" value={formatINR(Number(app.amount))} />
            <Item label="Tenure" value={formatTenure(app.tenure_months)} />
            <Item label="EMI" value={formatINR(Math.round(Number(app.emi)))} />
            <Item label="Rate" value={`${Number(app.rate).toFixed(2)}%`} />
            <Item label="APR" value={app.apr ? `${Number(app.apr).toFixed(2)}%` : "—"} />
            <Item label="Processing fee" value={formatINR(Math.round(Number(app.processing_fee)))} />
            <Item label="Purpose" value={purposeLabels[purposeKey] ?? app.purpose ?? "—"} />
            <Item label="First EMI" value={app.first_emi_date ? new Date(`${app.first_emi_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"} />
          </dl>
          <div className="mt-6 flex flex-wrap gap-3">
            {hasSchedule && (
              <Link href={`/repayments/${app.id}`} className={buttonVariants()}>
                Repayment schedule
              </Link>
            )}
            {hasAgreement && (
              <a href={`/api/applications/${app.id}/agreement`} className={buttonVariants({ variant: "secondary" })} download>
                Download sample loan agreement (PDF)
              </a>
            )}
            {cancellable && <CancelApplicationButton id={app.id} />}
          </div>
        </section>

        <section>
          <h2 className="text-xl font-semibold">Timeline</h2>
          <ol className="mt-4 grid gap-4 border-l border-line pl-5">
            {history.map((h) => (
              <li key={h.id} className="relative">
                <span className="absolute -left-[1.6rem] top-1.5 size-2.5 rounded-full bg-primary" aria-hidden="true" />
                <p className="font-medium">{APPLICATION_STATUS[h.to_status]?.label ?? h.to_status}</p>
                <p className="text-sm text-muted-foreground">
                  {new Date(h.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                </p>
                {h.note && <p className="mt-1 text-sm">{h.note}</p>}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </Container>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-medium tabular-nums">{value}</dd>
    </div>
  );
}
