import "server-only";
import { formatINR } from "@/lib/format/inr";
import { sql, sqlOne } from "@/lib/db";

/**
 * A short, masked summary of the signed-in user's own data (read with their
 * session, so RLS applies). No PAN, phone, email or exact address.
 */
export async function userContext(userId: string): Promise<string> {
  const [profile, report, results, loans] = await Promise.all([
    sqlOne<{ full_name: string | null; completeness: number; employment_type: string | null; monthly_income: number | null; existing_emis: number | null }>(
      "select full_name, completeness, employment_type, monthly_income, existing_emis from public.profiles where id = $1",
      [userId],
    ),
    sqlOne<{ status: string; credit_score: number | null; expires_at: string | null }>(
      "select status, credit_score, expires_at from public.credit_reports where user_id = $1 order by created_at desc limit 1",
      [userId],
    ),
    sql<{ status: string; product: { name: string }; predictions: { approval_prob: number; max_safe_amount: number; predicted_rate: number } | null }>(
      `select a.status, json_build_object('name', p.name) as product,
              (select row_to_json(x) from (select approval_prob, max_safe_amount, predicted_rate from public.predictions where assessment_id = a.id) x) as predictions
         from public.eligibility_assessments a join public.loan_products p on p.id = a.product_id
        where a.user_id = $1 and a.requested_amount is null and a.expires_at > now()
        order by a.created_at desc limit 80`,
      [userId],
    ),
    sql<{ reference_no: string; status: string; amount: number; product: { name: string } }>(
      `select a.reference_no, a.status, a.amount, json_build_object('name', p.name) as product
         from public.loan_applications a join public.loan_products p on p.id = a.product_id
        where a.user_id = $1 order by a.created_at desc limit 5`,
      [userId],
    ),
  ]);

  const lines: string[] = [];
  if (profile) {
    lines.push(`First name: ${profile.full_name?.split(" ")[0] ?? "unknown"}. Profile ${profile.completeness}% complete.`);
    if (profile.employment_type) lines.push(`Employment: ${profile.employment_type.replaceAll("_", " ")}.`);
    if (profile.monthly_income) lines.push(`Monthly income: ${formatINR(Number(profile.monthly_income))}; existing EMIs: ${formatINR(Number(profile.existing_emis ?? 0))}.`);
  }
  if (report) {
    lines.push(`Latest credit report: ${report.status}, score ${report.credit_score ?? "none (new to credit)"}${report.expires_at ? `, valid until ${new Date(report.expires_at).toISOString().slice(0, 10)}` : ""}.`);
  } else {
    lines.push("No credit report uploaded yet.");
  }
  const seen = new Set<string>();
  const eligible: string[] = [];
  let checked = 0;
  for (const r of results ?? []) {
    const name = (r.product as unknown as { name: string }).name;
    if (seen.has(name)) continue;
    seen.add(name);
    checked++;
    const p = (Array.isArray(r.predictions) ? r.predictions[0] : r.predictions) as { approval_prob: number; max_safe_amount: number; predicted_rate: number } | null;
    if (r.status === "eligible" && p && eligible.length < 5) {
      eligible.push(`${name} (approval ~${Math.round(p.approval_prob * 100)}%, safe up to ${formatINR(Number(p.max_safe_amount))}, ~${Number(p.predicted_rate).toFixed(1)}%)`);
    }
  }
  if (checked > 0) lines.push(`Eligibility checked for ${checked} loans. Top eligible: ${eligible.join("; ") || "none"}.`);
  for (const l of loans ?? []) {
    lines.push(`Application ${l.reference_no}: ${(l.product as unknown as { name: string }).name}, ${formatINR(Number(l.amount))}, status ${l.status}.`);
  }
  return lines.join("\n");
}
