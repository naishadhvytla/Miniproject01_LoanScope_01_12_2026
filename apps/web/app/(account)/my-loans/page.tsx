import type { Metadata } from "next";
import Link from "next/link";
import { ApplicationStatus } from "@/components/applications/status";
import { Container } from "@/components/layout/container";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { formatINR, formatTenure } from "@/lib/format/inr";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "My loans", robots: { index: false } };

export default async function MyLoansPage() {
  const user = await requireUser("/my-loans");
  const supabase = await createSupabaseServerClient();
  const { data: apps } = await supabase
    .from("loan_applications")
    .select("id, reference_no, status, amount, tenure_months, emi, created_at, product:product_id(name, slug)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  return (
    <Container className="py-10 md:py-14">
      <h1 className="text-3xl font-semibold sm:text-4xl">My loans</h1>
      <p className="mt-2 text-muted-foreground">Applications, approvals and active loans.</p>
      {(apps ?? []).length === 0 ? (
        <div className="mt-8 max-w-xl rounded-xl border border-line bg-surface p-6">
          <p className="text-muted-foreground">You have no applications yet. Check your eligibility to find a loan you can apply for.</p>
          <Link href="/eligibility" className={`${buttonVariants()} mt-5`}>
            Check eligibility
          </Link>
        </div>
      ) : (
        <ul className="mt-8 grid gap-4">
          {(apps ?? []).map((a) => {
            const product = a.product as unknown as { name: string; slug: string };
            return (
              <li key={a.id}>
                <Link href={`/my-loans/${a.id}`} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-surface p-5 hover:border-accent">
                  <div className="min-w-0">
                    <p className="font-semibold">{product.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {a.reference_no} · {formatINR(Number(a.amount))} for {formatTenure(a.tenure_months)} · EMI {formatINR(Math.round(Number(a.emi)))}
                    </p>
                  </div>
                  <ApplicationStatus status={a.status} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Container>
  );
}
