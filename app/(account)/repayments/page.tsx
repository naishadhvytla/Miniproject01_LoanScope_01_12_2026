import type { Metadata } from "next";
import Link from "next/link";
import { ApplicationStatus } from "@/components/applications/status";
import { Container } from "@/components/layout/container";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { formatINR } from "@/lib/format/inr";

export const metadata: Metadata = { title: "Repayments", robots: { index: false } };

export default async function RepaymentsPage() {
  const user = await requireUser("/repayments");
  const loans = await sql<{ id: string; reference_no: string; status: string; amount: number; product: string; paid: number; total: number; next_due: string | null; next_amount: number | null; overdue: number }>(
    `select a.id, a.reference_no, a.status, a.amount, p.name as product,
            count(s.*) filter (where s.status = 'paid')::int as paid, count(s.*)::int as total,
            min(s.due_date) filter (where s.status <> 'paid') as next_due,
            (select s2.emi - s2.paid_amount from public.repayment_schedules s2 where s2.application_id = a.id and s2.status <> 'paid' order by s2.month_no limit 1) as next_amount,
            count(s.*) filter (where s.status = 'overdue')::int as overdue
       from public.loan_applications a
       join public.loan_products p on p.id = a.product_id
       join public.repayment_schedules s on s.application_id = a.id
      where a.user_id = $1 and a.status in ('active', 'closed')
      group by a.id, p.name order by a.status, a.created_at desc`,
    [user.id],
  );

  return (
    <Container className="py-10 md:py-14">
      <h1 className="text-3xl font-semibold sm:text-4xl">Repayments</h1>
      <p className="mt-2 text-muted-foreground">Your EMI schedules, payments and part-payment options.</p>
      {loans.length === 0 ? (
        <div className="mt-8 max-w-xl rounded-xl border border-line bg-surface p-6">
          <p className="text-muted-foreground">No active loans yet. Once a loan is approved and disbursed, its EMI schedule appears here.</p>
          <Link href="/my-loans" className={`${buttonVariants({ variant: "secondary" })} mt-5`}>
            My loans
          </Link>
        </div>
      ) : (
        <ul className="mt-8 grid gap-4">
          {loans.map((l) => (
            <li key={l.id}>
              <Link href={`/repayments/${l.id}`} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-surface p-5 hover:border-accent">
                <div className="min-w-0">
                  <p className="font-medium">{l.product}</p>
                  <p className="text-sm text-muted-foreground">
                    {l.reference_no} · {formatINR(Number(l.amount))} · {l.paid} of {l.total} EMIs paid
                  </p>
                </div>
                <div className="text-right">
                  <ApplicationStatus status={l.status} />
                  {l.next_due && (
                    <p className={`mt-1 text-sm ${l.overdue ? "font-medium text-danger" : "text-muted-foreground"}`}>
                      {l.overdue ? `${l.overdue} overdue · ` : ""}Next {formatINR(Math.round(Number(l.next_amount)))} on{" "}
                      {new Date(`${l.next_due}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                    </p>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Container>
  );
}
