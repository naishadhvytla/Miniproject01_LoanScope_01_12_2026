import type { Metadata } from "next";
import Link from "next/link";
import { sqlOne } from "@/lib/db";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminOverviewPage() {
  const count = async (table: "loan_applications" | "credit_reports", statuses: string[]) => {
    const row = await sqlOne<{ n: number }>(`select count(*)::int as n from public.${table} where status = any($1)`, [statuses]);
    return row?.n ?? 0;
  };
  const [toReview, inReview, reportsToReview] = await Promise.all([
    count("loan_applications", ["submitted"]),
    count("loan_applications", ["under_review"]),
    count("credit_reports", ["needs_review"]),
  ]);
  return (
    <div>
      <h1 className="text-2xl font-semibold">Overview</h1>
      <dl className="mt-6 grid gap-4 sm:grid-cols-3">
        <Kpi label="Applications waiting" value={toReview} href="/admin/applications" />
        <Kpi label="Applications in review" value={inReview} href="/admin/applications" />
        <Kpi label="Reports needing review" value={reportsToReview} href="/admin/reports" />
      </dl>
    </div>
  );
}

function Kpi({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link href={href} className="rounded-xl border border-line bg-surface p-5 hover:border-accent">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-display text-3xl font-semibold tabular-nums">{value}</dd>
    </Link>
  );
}
