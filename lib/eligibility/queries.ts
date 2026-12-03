import "server-only";
import type { ProductRules } from "@/lib/catalogue/rules";
import { sql, sqlOne } from "@/lib/db";
import type { Condition, Counterfactual, EligibilityStatus, FailedRule, Factor, RiskBand } from "./types";

export type AssessmentView = {
  id: string;
  status: EligibilityStatus;
  failedRules: FailedRule[];
  conditions: Condition[];
  requestedAmount: number | null;
  requestedTenure: number | null;
  createdAt: string;
  expiresAt: string;
  product: { slug: string; name: string; categorySlug: string; categoryName: string; rules: ProductRules };
  prediction: {
    approvalProb: number;
    defaultProb: number;
    riskBand: RiskBand;
    maxSafeAmount: number;
    recommendedAmount: number | null;
    recommendedTenure: number | null;
    rate: number;
    newEmi: number | null;
    foirAfter: number | null;
    askedAmount: number | null;
    askedTenure: number | null;
    positive: Factor[];
    negative: Factor[];
    counterfactuals: Counterfactual[];
    narrative: string | null;
    modelVersion: string;
  } | null;
};

// One row per assessment with its product (and category) and prediction as JSON.
const SELECT = `
  select a.id, a.status, a.failed_rules, a.conditions, a.requested_amount, a.requested_tenure_months, a.created_at, a.expires_at,
         json_build_object('slug', p.slug, 'name', p.name, 'rules', p.rules, 'category', json_build_object('slug', c.slug, 'name', c.name)) as product,
         (select row_to_json(pr) from (
            select approval_prob, default_prob, risk_band, max_safe_amount, recommended_amount, recommended_tenure, predicted_rate,
                   shap, counterfactuals, narrative, model_version
              from public.predictions where assessment_id = a.id) pr) as predictions
    from public.eligibility_assessments a
    join public.loan_products p on p.id = a.product_id
    join public.loan_categories c on c.id = p.category_id`;

type Row = Record<string, unknown>;

function toView(row: Row): AssessmentView {
  const product = row.product as { slug: string; name: string; rules: ProductRules; category: { slug: string; name: string } };
  const predRaw = row.predictions as Row | Row[] | null;
  const pred = Array.isArray(predRaw) ? predRaw[0] : predRaw;
  const shap = (pred?.shap ?? {}) as { positive?: Factor[]; negative?: Factor[]; new_emi?: number; foir_after?: number; requested_amount?: number; requested_tenure_months?: number };
  return {
    id: row.id as string,
    status: row.status as EligibilityStatus,
    failedRules: (row.failed_rules ?? []) as FailedRule[],
    conditions: (row.conditions ?? []) as Condition[],
    requestedAmount: row.requested_amount === null ? null : Number(row.requested_amount),
    requestedTenure: (row.requested_tenure_months as number | null) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
    expiresAt: new Date(row.expires_at as string).toISOString(),
    product: { slug: product.slug, name: product.name, rules: product.rules, categorySlug: product.category.slug, categoryName: product.category.name },
    prediction: pred
      ? {
          approvalProb: Number(pred.approval_prob),
          defaultProb: Number(pred.default_prob),
          riskBand: pred.risk_band as RiskBand,
          maxSafeAmount: Number(pred.max_safe_amount),
          recommendedAmount: pred.recommended_amount === null ? null : Number(pred.recommended_amount),
          recommendedTenure: (pred.recommended_tenure as number | null) ?? null,
          rate: Number(pred.predicted_rate),
          newEmi: shap.new_emi ?? null,
          foirAfter: shap.foir_after ?? null,
          askedAmount: shap.requested_amount ?? null,
          askedTenure: shap.requested_tenure_months ?? null,
          positive: shap.positive ?? [],
          negative: shap.negative ?? [],
          counterfactuals: (pred.counterfactuals ?? []) as Counterfactual[],
          narrative: (pred.narrative as string | null) ?? null,
          modelVersion: pred.model_version as string,
        }
      : null,
  };
}

/** Is eligibility unlocked for this user? (complete profile + a valid analysed report) */
export async function getAssessmentGate(userId: string) {
  const row = await sqlOne<{ complete: boolean; report_id: string | null; expires_at: string | null }>(
    `select coalesce((select completeness = 100 from public.profiles where id = $1), false) as complete,
            r.id as report_id, r.expires_at
       from (select 1) one
       left join lateral (
         select id, expires_at from public.credit_reports
          where user_id = $1 and status = 'analysed' and expires_at > now()
          order by report_date desc, created_at desc limit 1) r on true`,
    [userId],
  );
  return {
    profileComplete: Boolean(row?.complete),
    reportId: row?.report_id ?? null,
    reportExpiresAt: row?.expires_at ? new Date(row.expires_at).toISOString() : null,
  };
}

/** Latest overview result per product for the current valid report. */
export async function getOverview(userId: string, reportId: string): Promise<AssessmentView[]> {
  const rows = await sql<Row>(
    `${SELECT}
      where a.user_id = $1 and a.report_id = $2 and a.requested_amount is null and a.expires_at > now()
      order by a.created_at desc limit 500`,
    [userId, reportId],
  );
  const seen = new Set<string>();
  const out: AssessmentView[] = [];
  for (const row of rows) {
    const view = toView(row);
    if (seen.has(view.product.slug)) continue;
    seen.add(view.product.slug);
    out.push(view);
  }
  return out;
}

/** Latest result (any amount/tenure) for one product. */
export async function getLatestForProduct(userId: string, reportId: string, slug: string): Promise<AssessmentView | null> {
  const row = await sqlOne<Row>(
    `${SELECT}
      where a.user_id = $1 and a.report_id = $2 and p.slug = $3 and a.expires_at > now()
      order by a.created_at desc limit 1`,
    [userId, reportId, slug],
  );
  return row ? toView(row) : null;
}

/** Products to show first: eligible, highest approval chance, one per family name. */
export function recommended(views: AssessmentView[], limit = 6): AssessmentView[] {
  return views
    .filter((v) => v.status === "eligible" && v.prediction)
    .sort((a, b) => b.prediction!.approvalProb - a.prediction!.approvalProb || b.prediction!.maxSafeAmount - a.prediction!.maxSafeAmount)
    .slice(0, limit);
}
