import "server-only";
import type { ProductRules } from "@/lib/catalogue/rules";
import { createSupabaseServerClient } from "@/lib/supabase/server";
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

const SELECT =
  "id, status, failed_rules, conditions, requested_amount, requested_tenure_months, created_at, expires_at, " +
  "product:product_id(slug, name, rules, category:category_id(slug, name)), " +
  "predictions(approval_prob, default_prob, risk_band, max_safe_amount, recommended_amount, recommended_tenure, predicted_rate, shap, counterfactuals, narrative, model_version)";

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
    createdAt: row.created_at as string,
    expiresAt: row.expires_at as string,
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

/** Is eligibility unlocked for the signed-in user? (database function, RLS-safe) */
export async function getAssessmentGate() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("my_assessment_gate").maybeSingle();
  return {
    profileComplete: Boolean(data?.profile_complete),
    reportId: (data?.report_id as string | null) ?? null,
    reportExpiresAt: (data?.report_expires_at as string | null) ?? null,
  };
}

/** Latest overview result per product for the current valid report. */
export async function getOverview(reportId: string): Promise<AssessmentView[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("eligibility_assessments")
    .select(SELECT)
    .eq("report_id", reportId)
    .is("requested_amount", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(500);
  const seen = new Set<string>();
  const out: AssessmentView[] = [];
  for (const row of (data ?? []) as unknown as Row[]) {
    const view = toView(row);
    if (seen.has(view.product.slug)) continue;
    seen.add(view.product.slug);
    out.push(view);
  }
  return out;
}

/** Latest result (any amount/tenure) for one product. */
export async function getLatestForProduct(reportId: string, slug: string): Promise<AssessmentView | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("eligibility_assessments")
    .select(SELECT + ", p:product_id!inner(slug)")
    .eq("report_id", reportId)
    .eq("p.slug", slug)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  const row = (data ?? [])[0] as unknown as Row | undefined;
  return row ? toView(row) : null;
}

/** Products to show first: eligible, highest approval chance, one per family name. */
export function recommended(views: AssessmentView[], limit = 6): AssessmentView[] {
  return views
    .filter((v) => v.status === "eligible" && v.prediction)
    .sort((a, b) => b.prediction!.approvalProb - a.prediction!.approvalProb || b.prediction!.maxSafeAmount - a.prediction!.maxSafeAmount)
    .slice(0, limit);
}
