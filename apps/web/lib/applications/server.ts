import "server-only";
import { formatINR } from "@/lib/format/inr";
import { loadProducts, runAssessment } from "@/lib/eligibility/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import type { ApplicationInput } from "./schema";
import { loanTerms, maxLtvFor } from "./terms";

export class ApplicationError extends Error {
  constructor(
    message: string,
    public status = 400,
    public details?: unknown,
  ) {
    super(message);
  }
}

type JsonValue = NonNullable<Json>;

/**
 * Save a draft or submit an application (PRD §8). Submitting re-runs the
 * eligibility check for this exact amount and tenure (so a changed profile is
 * picked up) and needs "eligible"; the database trigger checks it again.
 */
export async function saveApplication(userId: string, input: ApplicationInput) {
  const [product] = await loadProducts(input.productSlug);
  if (!product) throw new ApplicationError("Unknown loan product.", 404);
  const rules = product.rules;
  if (input.amount < rules.min_amount || input.amount > rules.max_amount) {
    throw new ApplicationError(`Choose an amount between ${formatINR(rules.min_amount)} and ${formatINR(rules.max_amount)}.`);
  }
  if (input.tenureMonths < rules.min_tenure_months || input.tenureMonths > rules.max_tenure_months) {
    throw new ApplicationError("Choose a tenure within the product's range.");
  }
  if (rules.secured) {
    if (!input.collateral) throw new ApplicationError("This is a secured loan: tell us about the collateral.");
    const ltv = maxLtvFor(input.amount, rules);
    if (ltv !== null && input.amount > input.collateral.estimatedValue * ltv) {
      throw new ApplicationError(
        `The loan can be at most ${Math.round(ltv * 100)}% of the collateral's value (${formatINR(input.collateral.estimatedValue * ltv)}).`,
      );
    }
  }

  const admin = createSupabaseAdminClient();
  let rate = rules.base_rate_min;
  let assessmentId: string | null = null;
  if (input.action === "submit") {
    const [result] = await runAssessment(userId, { productSlug: input.productSlug, amount: input.amount, tenureMonths: input.tenureMonths });
    if (!result || result.status !== "eligible") {
      const { data: a } = result
        ? await admin.from("eligibility_assessments").select("conditions, failed_rules").eq("id", result.assessmentId).single()
        : { data: null };
      throw new ApplicationError("You are not eligible for this loan at this amount and tenure.", 409, {
        status: result?.status ?? "not_eligible",
        conditions: a?.conditions ?? [],
        failedRules: a?.failed_rules ?? [],
      });
    }
    assessmentId = result.assessmentId;
    const { data: pred } = await admin.from("predictions").select("predicted_rate").eq("assessment_id", assessmentId).single();
    rate = Math.min(rules.base_rate_max, Math.max(rules.base_rate_min, Number(pred?.predicted_rate ?? rules.base_rate_min)));
  }

  const terms = loanTerms(input.amount, rate, input.tenureMonths, rules.processing_fee_pct);
  const row = {
    user_id: userId,
    product_id: product.id,
    amount: input.amount,
    tenure_months: input.tenureMonths,
    rate: Math.round(rate * 1000) / 1000,
    emi: terms.emi,
    processing_fee: terms.processingFee,
    apr: terms.apr,
    purpose: input.purposeNote ? `${input.purpose}: ${input.purposeNote}` : input.purpose,
    co_applicant: (input.coApplicant ?? null) as JsonValue | null,
    collateral: (input.collateral ?? null) as JsonValue | null,
    first_emi_date: terms.firstEmiDate,
    status: input.action === "submit" ? "submitted" : "draft",
  };

  // One draft per product: update it in place, or move it to "submitted".
  const { data: draft } = await admin
    .from("loan_applications")
    .select("id")
    .eq("user_id", userId)
    .eq("product_id", product.id)
    .eq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const query = draft
    ? admin.from("loan_applications").update(row).eq("id", draft.id).select("id, reference_no, status").single()
    : admin.from("loan_applications").insert(row).select("id, reference_no, status").single();
  const { data, error } = await query;
  if (error || !data) {
    // The database trigger is the last word on eligibility.
    if (error?.code === "23514") throw new ApplicationError(error.message, 409);
    throw new ApplicationError("Could not save the application. Please try again.", 500);
  }
  return { ...data, assessmentId };
}

/** Customers may cancel until a decision is made. */
export async function cancelApplication(userId: string, applicationId: string) {
  const admin = createSupabaseAdminClient();
  const { data: app } = await admin.from("loan_applications").select("id, status, user_id").eq("id", applicationId).maybeSingle();
  if (!app || app.user_id !== userId) throw new ApplicationError("Application not found.", 404);
  if (!["draft", "submitted", "under_review"].includes(app.status)) {
    throw new ApplicationError("This application can no longer be cancelled.", 409);
  }
  const { error } = await admin.from("loan_applications").update({ status: "cancelled" }).eq("id", applicationId);
  if (error) throw new ApplicationError("Could not cancel. Please try again.", 500);
}

/**
 * Officer decisions (PRD §8). A reason is mandatory for approve and reject;
 * approval is refused (here and by the database) unless the applicant is
 * still eligible.
 */
export async function decideApplication(officerId: string, applicationId: string, action: "review" | "approve" | "reject", reason?: string) {
  const admin = createSupabaseAdminClient();
  const { data: app } = await admin.from("loan_applications").select("id, status, user_id, product_id").eq("id", applicationId).maybeSingle();
  if (!app) throw new ApplicationError("Application not found.", 404);
  if (app.user_id === officerId) throw new ApplicationError("You cannot decide on your own application.", 403);
  if (action === "review") {
    if (app.status !== "submitted") throw new ApplicationError("Only submitted applications can be taken into review.", 409);
    const { error } = await admin.from("loan_applications").update({ status: "under_review", decided_by: officerId }).eq("id", applicationId);
    if (error) throw new ApplicationError(error.message, 409);
    return { status: "under_review" };
  }
  if (!reason || reason.length < 5) throw new ApplicationError("Give a reason of at least 5 characters for the decision.");
  if (!["submitted", "under_review"].includes(app.status)) throw new ApplicationError("This application has already been decided.", 409);
  const status = action === "approve" ? "approved" : "rejected";
  const { error } = await admin
    .from("loan_applications")
    .update({ status, decision_reason: reason, decided_by: officerId })
    .eq("id", applicationId);
  if (error) {
    if (error.code === "23514") throw new ApplicationError("The applicant is no longer eligible (for example, their report expired), so this cannot be approved.", 409);
    throw new ApplicationError("Could not record the decision.", 500);
  }
  return { status };
}

/** Is this user a loan officer or admin? */
export async function staffRole(userId: string): Promise<"loan_officer" | "admin" | null> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin.from("profiles").select("role").eq("id", userId).single();
  return data?.role === "loan_officer" || data?.role === "admin" ? data.role : null;
}
