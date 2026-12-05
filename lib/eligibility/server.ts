import "server-only";
import { createHash } from "node:crypto";
import { productRulesSchema, type ProductRules } from "@/lib/catalogue/rules";
import { sql, sqlOne, transaction } from "@/lib/db";
import type { Profile } from "@/lib/db/types";
import { predict } from "@/lib/ml/predict";
import { decide, narrative } from "./decision";
import { productFamily, type ProductFamily } from "./family";
import { evaluateGates } from "./gates";
import type { Condition, EligibilityStatus, FailedRule, ProductPrediction } from "./types";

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

type ValidReport = { id: string; credit_score: number | null; expires_at: string; report_date: string; bureau: string | null };

/** Everything the eligibility engine reads for one user. */
export async function loadApplicantContext(userId: string) {
  // Profile and latest valid report (with its features) in parallel: one round-trip each.
  const [profile, reportRow] = await Promise.all([
    sqlOne<Profile>("select * from public.profiles where id = $1", [userId]),
    sqlOne<ValidReport & { derived_features: Record<string, number | boolean | null> | null }>(
      `select r.id, r.credit_score, r.expires_at, r.report_date, r.bureau, d.derived_features
         from public.credit_reports r left join public.credit_report_data d on d.report_id = r.id
        where r.user_id = $1 and r.status = 'analysed' and r.expires_at > now()
        order by r.report_date desc, r.created_at desc limit 1`,
      [userId],
    ),
  ]);
  const report: ValidReport | null = reportRow
    ? { id: reportRow.id, credit_score: reportRow.credit_score, expires_at: reportRow.expires_at, report_date: reportRow.report_date, bureau: reportRow.bureau }
    : null;
  const detail = reportRow?.derived_features ? { derived_features: reportRow.derived_features } : null;

  const locks: LockReason[] = [];
  if (!profile || profile.completeness < 100) {
    locks.push({ code: "profile_incomplete", message: "Complete your profile so lenders' rules can be checked.", href: "/profile", action: "Complete profile" });
  }
  if (!report) {
    locks.push({ code: "no_valid_report", message: "Upload a credit report from the last 90 days. It is what lenders look at first.", href: "/credit-report/upload", action: "Upload credit report" });
  }
  const features = { ...(detail?.derived_features ?? {}) };
  if (report) features.credit_score = report.credit_score;
  return { profile, report, features, locks };
}

/** Active, applicable products (guides excluded), with validated rules. */
export async function loadProducts(slug?: string): Promise<CatalogueProduct[]> {
  const rows = await sql<{ id: string; slug: string; name: string; rules: unknown; category_slug: string; category_name: string }>(
    `select p.id, p.slug, p.name, p.rules, c.slug as category_slug, c.name as category_name
       from public.loan_products p join public.loan_categories c on c.id = p.category_id
      where p.kind = 'product' and p.active and ($1::text is null or p.slug = $1)
      order by p.sort_order`,
    [slug ?? null],
  );
  const products: CatalogueProduct[] = [];
  for (const row of rows) {
    const parsed = productRulesSchema.safeParse(row.rules);
    if (!parsed.success) continue;
    products.push({
      id: row.id,
      slug: row.slug,
      name: row.name,
      categorySlug: row.category_slug,
      categoryName: row.category_name,
      family: productFamily(row.category_slug, row.slug, parsed.data),
      rules: parsed.data,
    });
  }
  return products;
}

export type AssessOptions = { productSlug?: string; amount?: number; tenureMonths?: number; counterfactuals?: boolean };
export type AssessmentResult = { assessmentId: string; slug: string; status: EligibilityStatus; reused: boolean };

/**
 * Run (or reuse) assessments for one user: rule gates first, then the models
 * for products whose gates pass (PRD §7). Results are stored; a database
 * trigger re-checks report validity and profile completeness, and caps expiry
 * at the report's expiry.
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

  const hashes = new Map<string, string>();
  for (const p of products) {
    hashes.set(
      p.slug,
      sha256({
        v: 2,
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
  const existing = await sql<{ id: string; inputs_hash: string; status: EligibilityStatus }>(
    `select id, inputs_hash, status from public.eligibility_assessments
      where user_id = $1 and report_id = $2 and inputs_hash = any($3) and expires_at > now()
      order by created_at desc`,
    [userId, report.id, [...hashes.values()]],
  );
  const reused = new Map<string, { id: string; status: EligibilityStatus }>();
  for (const row of existing) if (!reused.has(row.inputs_hash)) reused.set(row.inputs_hash, { id: row.id, status: row.status });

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

  const response = toPredict.length
    ? predict({
        applicant: {
          monthly_income: Number(profile.monthly_income ?? 0),
          other_income: Number(profile.other_income ?? 0),
          monthly_expenses: profile.monthly_expenses === null ? null : Number(profile.monthly_expenses),
          existing_emi: profile.existing_emis === null ? null : Number(profile.existing_emis),
          dependants: profile.dependants ?? 0,
          years_in_job: Number(profile.years_in_current_job ?? 0),
          employment_type: profile.employment_type ?? "salaried",
          residence_type: profile.residence_type ?? "rented",
        },
        reportFeatures: features,
        products: toPredict.map(({ product: p }) => ({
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
        counterfactuals: withCf,
      })
    : null;
  const bySlug = new Map<string, ProductPrediction>((response?.predictions ?? []).map((p) => [p.slug, p]));
  const perItemLatency = response ? Math.round(response.latency_ms / Math.max(1, toPredict.length)) : 0;

  await transaction(async (tx) => {
    const insertAssessment = (product: CatalogueProduct, hash: string, status: EligibilityStatus, failed: FailedRule[], conditions: Condition[], modelVersion: string | null) =>
      tx.query<{ id: string }>(
        `insert into public.eligibility_assessments
           (user_id, report_id, product_id, status, failed_rules, conditions, requested_amount, requested_tenure_months, inputs_hash, model_version, expires_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
        [userId, report.id, product.id, status, JSON.stringify(failed), JSON.stringify(conditions), request.amount ?? null, request.tenureMonths ?? null, hash, modelVersion, report.expires_at],
      );

    for (const { product, hash, failed } of failedRows) {
      const [row] = await insertAssessment(product, hash, "not_eligible", failed, [], null);
      results.push({ assessmentId: row!.id, slug: product.slug, status: "not_eligible", reused: false });
    }
    for (const { product, hash } of toPredict) {
      const prediction = bySlug.get(product.slug)!;
      const { status, conditions } = decide(prediction, product.rules);
      const [row] = await insertAssessment(product, hash, status, [], conditions, response!.model_version);
      await tx.query(
        `insert into public.predictions (assessment_id, approval_prob, default_prob, risk_band, max_safe_amount, recommended_amount,
           recommended_tenure, predicted_rate, shap, counterfactuals, narrative, model_version, latency_ms)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          row!.id, round(prediction.approval_prob, 4), round(prediction.default_prob, 4), prediction.risk_band, prediction.max_safe_amount,
          prediction.recommended_amount, prediction.recommended_tenure, prediction.predicted_rate,
          JSON.stringify({ ...prediction.shap, requested_amount: prediction.requested_amount, requested_tenure_months: prediction.requested_tenure_months, new_emi: prediction.new_emi, foir_after: prediction.foir_after }),
          JSON.stringify(prediction.counterfactuals), narrative(product.name, status, prediction), response!.model_version, perItemLatency,
        ],
      );
      results.push({ assessmentId: row!.id, slug: product.slug, status, reused: false });
    }
  });
  return results;
}

function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function round(n: number, digits: number) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export type { Condition, FailedRule };
