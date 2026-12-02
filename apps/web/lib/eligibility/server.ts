import "server-only";
import { createHash } from "node:crypto";
import { productRulesSchema, type ProductRules } from "@/lib/catalogue/rules";
import { mlFetch, MlUnavailableError } from "@/lib/ml/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

type JsonValue = NonNullable<Json>;
import { decide, narrative } from "./decision";
import { productFamily, type ProductFamily } from "./family";
import { evaluateGates } from "./gates";
import type { Condition, EligibilityStatus, FailedRule, ProductPrediction } from "./types";

export { MlUnavailableError };

/** Why eligibility cannot be checked yet (PRD §7 step 1: the "locked" state). */
export type LockReason = { code: "profile_incomplete" | "no_valid_report"; message: string; href: string; action: string };

export type CatalogueProduct = {
  id: string;
  slug: string;
  name: string;
  categorySlug: string;
  categoryName: string;
  family: ProductFamily;
  rules: ProductRules;
};

/** Everything the eligibility engine reads, loaded with the service role for one user. */
export async function loadApplicantContext(userId: string) {
  const admin = createSupabaseAdminClient();
  const { data: profile } = await admin.from("profiles").select("*").eq("id", userId).single();
  const { data: report } = await admin
    .from("credit_reports")
    .select("id, credit_score, expires_at, report_date, bureau")
    .eq("user_id", userId)
    .eq("status", "analysed")
    .gt("expires_at", new Date().toISOString())
    .order("report_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data: detail } = report
    ? await admin.from("credit_report_data").select("derived_features").eq("report_id", report.id).maybeSingle()
    : { data: null };

  const locks: LockReason[] = [];
  if (!profile || profile.completeness < 100) {
    locks.push({
      code: "profile_incomplete",
      message: "Complete your profile so lenders' rules can be checked.",
      href: "/profile",
      action: "Complete profile",
    });
  }
  if (!report) {
    locks.push({
      code: "no_valid_report",
      message: "Upload a credit report from the last 90 days. It is what lenders look at first.",
      href: "/credit-report/upload",
      action: "Upload credit report",
    });
  }
  const features = { ...((detail?.derived_features ?? {}) as Record<string, number | boolean | null>) };
  if (report) features.credit_score = report.credit_score;
  return { profile, report, features, locks };
}

/** Active, applicable products (guides excluded), with validated rules. */
export async function loadProducts(slug?: string): Promise<CatalogueProduct[]> {
  const admin = createSupabaseAdminClient();
  let query = admin
    .from("loan_products")
    .select("id, slug, name, rules, category:category_id(slug, name)")
    .eq("kind", "product")
    .eq("active", true)
    .order("sort_order");
  if (slug) query = query.eq("slug", slug);
  const { data } = await query;
  const products: CatalogueProduct[] = [];
  for (const row of data ?? []) {
    const parsed = productRulesSchema.safeParse(row.rules);
    if (!parsed.success) continue;
    const category = row.category as unknown as { slug: string; name: string };
    products.push({
      id: row.id,
      slug: row.slug,
      name: row.name,
      categorySlug: category.slug,
      categoryName: category.name,
      family: productFamily(category.slug, row.slug, parsed.data),
      rules: parsed.data,
    });
  }
  return products;
}

export type AssessOptions = { productSlug?: string; amount?: number; tenureMonths?: number; counterfactuals?: boolean };

export type AssessmentResult = {
  assessmentId: string;
  slug: string;
  status: EligibilityStatus;
  reused: boolean;
};

const ML_BATCH = 40;

/**
 * Run (or reuse) assessments for one user: rule gates first, then the ML
 * models for products whose gates pass (PRD §7). Results are stored with the
 * service role; a database trigger re-checks report validity and profile
 * completeness, and caps expiry at the report's expiry.
 */
export async function runAssessment(userId: string, opts: AssessOptions = {}): Promise<AssessmentResult[]> {
  const ctx = await loadApplicantContext(userId);
  if (ctx.locks.length > 0 || !ctx.profile || !ctx.report) throw new Error("Eligibility is locked");
  const { profile, report, features } = ctx;
  const products = await loadProducts(opts.productSlug);
  if (products.length === 0) return [];

  const applicantGate = {
    dob: profile.dob!,
    monthlyIncome: Number(profile.monthly_income ?? 0),
    otherIncome: Number(profile.other_income ?? 0),
    existingEmi: Number(profile.existing_emis ?? 0),
    employmentType: profile.employment_type ?? "",
  };
  const credit = {
    creditScore: report.credit_score,
    dpd30Last12m: Number(features.dpd_30_plus_12m ?? 0),
    writtenOffCount: Number(features.written_off_count ?? 0),
  };
  const single = Boolean(opts.productSlug);
  const request = single ? { amount: opts.amount, tenureMonths: opts.tenureMonths } : {};
  const withCf = opts.counterfactuals ?? single;

  const admin = createSupabaseAdminClient();
  const hashes = new Map<string, string>();
  for (const p of products) {
    hashes.set(
      p.slug,
      sha256({
        v: 1,
        report: report.id,
        product: p.id,
        rules: p.rules,
        applicant: applicantGate,
        profile: [profile.monthly_expenses, profile.dependants, profile.years_in_current_job, profile.residence_type],
        request,
        withCf,
      }),
    );
  }

  // Reuse unexpired results for identical inputs.
  const { data: existing } = await admin
    .from("eligibility_assessments")
    .select("id, inputs_hash, status, product_id")
    .eq("user_id", userId)
    .eq("report_id", report.id)
    .in("inputs_hash", [...hashes.values()])
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false });
  const reused = new Map<string, { id: string; status: EligibilityStatus }>();
  for (const row of existing ?? []) {
    if (!reused.has(row.inputs_hash)) reused.set(row.inputs_hash, { id: row.id, status: row.status as EligibilityStatus });
  }

  const results: AssessmentResult[] = [];
  const toPredict: { product: CatalogueProduct; hash: string }[] = [];
  const failedRows: { product: CatalogueProduct; hash: string; failed: FailedRule[] }[] = [];
  for (const product of products) {
    const hash = hashes.get(product.slug)!;
    const hit = reused.get(hash);
    if (hit) {
      results.push({ assessmentId: hit.id, slug: product.slug, status: hit.status, reused: true });
      continue;
    }
    const failed = evaluateGates(product.rules, applicantGate, credit, request);
    if (failed.length > 0) failedRows.push({ product, hash, failed });
    else toPredict.push({ product, hash });
  }

  const base = (product: CatalogueProduct, hash: string) => ({
    user_id: userId,
    report_id: report.id,
    product_id: product.id,
    requested_amount: request.amount ?? null,
    requested_tenure_months: request.tenureMonths ?? null,
    inputs_hash: hash,
    expires_at: report.expires_at!,
  });

  if (failedRows.length > 0) {
    const { data, error } = await admin
      .from("eligibility_assessments")
      .insert(failedRows.map(({ product, hash, failed }) => ({ ...base(product, hash), status: "not_eligible", failed_rules: failed as unknown as JsonValue })))
      .select("id, product_id");
    if (error) throw new Error(`Could not store assessments: ${error.message}`);
    for (const row of data ?? []) {
      const product = failedRows.find((f) => f.product.id === row.product_id)!.product;
      results.push({ assessmentId: row.id, slug: product.slug, status: "not_eligible", reused: false });
    }
  }

  for (let i = 0; i < toPredict.length; i += ML_BATCH) {
    const batch = toPredict.slice(i, i + ML_BATCH);
    const response = await predict(profile, features, batch.map((b) => b.product), request, withCf);
    const bySlug = new Map(response.predictions.map((p) => [p.slug, p]));
    const decided = batch.map(({ product, hash }) => {
      const prediction = bySlug.get(product.slug)!;
      const { status, conditions } = decide(prediction, product.rules);
      return { product, hash, prediction, status, conditions };
    });
    const { data, error } = await admin
      .from("eligibility_assessments")
      .insert(
        decided.map(({ product, hash, status, conditions }) => ({
          ...base(product, hash),
          status,
          conditions: conditions as unknown as JsonValue,
          model_version: response.model_version,
        })),
      )
      .select("id, product_id");
    if (error) throw new Error(`Could not store assessments: ${error.message}`);
    const idByProduct = new Map((data ?? []).map((r) => [r.product_id, r.id]));
    const perItemLatency = Math.round(response.latency_ms / Math.max(1, batch.length));
    const { error: predError } = await admin.from("predictions").insert(
      decided.map(({ product, prediction, status }) => ({
        assessment_id: idByProduct.get(product.id)!,
        approval_prob: round(prediction.approval_prob, 4),
        default_prob: round(prediction.default_prob, 4),
        risk_band: prediction.risk_band,
        max_safe_amount: prediction.max_safe_amount,
        recommended_amount: prediction.recommended_amount,
        recommended_tenure: prediction.recommended_tenure,
        predicted_rate: prediction.predicted_rate,
        shap: { ...prediction.shap, requested_amount: prediction.requested_amount, requested_tenure_months: prediction.requested_tenure_months, new_emi: prediction.new_emi, foir_after: prediction.foir_after } as unknown as JsonValue,
        counterfactuals: prediction.counterfactuals as unknown as JsonValue,
        narrative: narrative(product.name, status, prediction),
        model_version: response.model_version,
        latency_ms: perItemLatency,
      })),
    );
    if (predError) throw new Error(`Could not store predictions: ${predError.message}`);
    for (const d of decided) {
      results.push({ assessmentId: idByProduct.get(d.product.id)!, slug: d.product.slug, status: d.status, reused: false });
    }
  }
  return results;
}

type Profile = NonNullable<Awaited<ReturnType<typeof loadApplicantContext>>["profile"]>;

async function predict(
  profile: Profile,
  features: Record<string, number | boolean | null>,
  products: CatalogueProduct[],
  request: { amount?: number; tenureMonths?: number },
  counterfactuals: boolean,
): Promise<{ model_version: string; predictions: ProductPrediction[]; latency_ms: number }> {
  const res = await mlFetch("/predict", {
    body: {
      applicant: {
        monthly_income: Number(profile.monthly_income ?? 0),
        other_income: Number(profile.other_income ?? 0),
        monthly_expenses: profile.monthly_expenses === null ? null : Number(profile.monthly_expenses),
        existing_emi: profile.existing_emis === null ? null : Number(profile.existing_emis),
        dependants: profile.dependants ?? 0,
        years_in_job: Number(profile.years_in_current_job ?? 0),
        employment_type: profile.employment_type,
        residence_type: profile.residence_type ?? "rented",
      },
      report_features: features,
      products: products.map((p) => ({
        slug: p.slug,
        family: p.family,
        min_amount: p.rules.min_amount,
        max_amount: p.rules.max_amount,
        min_tenure_months: p.rules.min_tenure_months,
        max_tenure_months: p.rules.max_tenure_months,
        base_rate_min: p.rules.base_rate_min,
        base_rate_max: p.rules.base_rate_max,
        max_foir: p.rules.max_foir,
        secured: p.rules.secured,
        requested_amount: request.amount ?? null,
        requested_tenure_months: request.tenureMonths ?? null,
      })),
      explain: true,
      counterfactuals,
    },
    timeoutMs: counterfactuals ? 20_000 : 25_000,
  });
  if (!res.ok) throw new MlUnavailableError(`ML /predict failed (${res.status})`);
  return (await res.json()) as { model_version: string; predictions: ProductPrediction[]; latency_ms: number };
}

function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function round(n: number, digits: number) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export type { Condition, FailedRule };
