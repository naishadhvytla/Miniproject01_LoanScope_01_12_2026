import "server-only";
import { formatINR } from "@/lib/format/inr";
import { loadProducts, runAssessment } from "@/lib/eligibility/server";
import { notify } from "@/lib/notifications/server";
import { pgCode, sqlOne, transaction } from "@/lib/db";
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

  let rate = rules.base_rate_min;
  let assessmentId: string | null = null;
  if (input.action === "submit") {
    const [result] = await runAssessment(userId, { productSlug: input.productSlug, amount: input.amount, tenureMonths: input.tenureMonths });
    if (!result || result.status !== "eligible") {
      const a = result
        ? await sqlOne<{ conditions: unknown; failed_rules: unknown }>("select conditions, failed_rules from public.eligibility_assessments where id = $1", [result.assessmentId])
        : null;
      throw new ApplicationError("You are not eligible for this loan at this amount and tenure.", 409, {
        status: result?.status ?? "not_eligible",
        conditions: a?.conditions ?? [],
        failedRules: a?.failed_rules ?? [],
      });
    }
    assessmentId = result.assessmentId;
    const pred = await sqlOne<{ predicted_rate: number }>("select predicted_rate from public.predictions where assessment_id = $1", [assessmentId]);
    rate = Math.min(rules.base_rate_max, Math.max(rules.base_rate_min, Number(pred?.predicted_rate ?? rules.base_rate_min)));
  }

  const terms = loanTerms(input.amount, rate, input.tenureMonths, rules.processing_fee_pct);
  const values = [
    userId,
    product.id,
    input.amount,
    input.tenureMonths,
    Math.round(rate * 1000) / 1000,
    terms.emi,
    terms.processingFee,
    terms.apr,
    input.purposeNote ? `${input.purpose}: ${input.purposeNote}` : input.purpose,
    input.coApplicant ? JSON.stringify(input.coApplicant) : null,
    input.collateral ? JSON.stringify(input.collateral) : null,
    terms.firstEmiDate,
    input.action === "submit" ? "submitted" : "draft",
  ];

  let saved: { id: string; reference_no: string; status: string; assessmentId: string | null };
  try {
    saved = await transaction(async (tx) => {
      // One draft per product: update it in place, or move it to "submitted".
      const [draft] = await tx.query<{ id: string }>(
        "select id from public.loan_applications where user_id = $1 and product_id = $2 and status = 'draft' order by created_at desc limit 1 for update",
        [userId, product.id],
      );
      const rows = draft
        ? await tx.query<{ id: string; reference_no: string; status: string }>(
            `update public.loan_applications set amount = $3, tenure_months = $4, rate = $5, emi = $6, processing_fee = $7, apr = $8,
               purpose = $9, co_applicant = $10, collateral = $11, first_emi_date = $12, status = $13
             where id = $14 and user_id = $1 and product_id = $2 returning id, reference_no, status`,
            [...values, draft.id],
          )
        : await tx.query<{ id: string; reference_no: string; status: string }>(
            `insert into public.loan_applications (user_id, product_id, amount, tenure_months, rate, emi, processing_fee, apr, purpose,
               co_applicant, collateral, first_emi_date, status)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id, reference_no, status`,
            values,
          );
      return { ...rows[0]!, assessmentId };
    }, userId);
  } catch (err) {
    // The database trigger is the last word on eligibility.
    if (pgCode(err) === "23514") throw new ApplicationError(err instanceof Error ? err.message : "Not eligible.", 409);
    throw new ApplicationError("Could not save the application. Please try again.", 500);
  }
  if (saved.status === "submitted") {
    await notify(userId, {
      type: "application.submitted",
      title: `Application ${saved.reference_no} submitted`,
      body: `Your ${product.name} application is with a loan officer. We'll tell you when there is a decision.`,
      link: `/my-loans/${saved.id}`,
      dedupeKey: `application_submitted:${saved.id}`,
      email: true,
    }).catch(() => false);
  }
  return saved;
}

/** Customers may cancel until a decision is made. */
export async function cancelApplication(userId: string, applicationId: string) {
  const app = await sqlOne<{ id: string; status: string; user_id: string }>("select id, status, user_id from public.loan_applications where id = $1", [applicationId]);
  if (!app || app.user_id !== userId) throw new ApplicationError("Application not found.", 404);
  if (!["draft", "submitted", "under_review"].includes(app.status)) {
    throw new ApplicationError("This application can no longer be cancelled.", 409);
  }
  try {
    await transaction((tx) => tx.query("update public.loan_applications set status = 'cancelled' where id = $1", [applicationId]), userId);
  } catch {
    throw new ApplicationError("Could not cancel. Please try again.", 500);
  }
}

/**
 * Officer decisions (PRD §8). A reason is mandatory for approve and reject;
 * approval is refused (here and by the database) unless the applicant is
 * still eligible.
 */
export async function decideApplication(officerId: string, applicationId: string, action: "review" | "approve" | "reject", reason?: string) {
  const app = await sqlOne<{ id: string; status: string; user_id: string; reference_no: string }>(
    "select id, status, user_id, reference_no from public.loan_applications where id = $1",
    [applicationId],
  );
  if (!app) throw new ApplicationError("Application not found.", 404);
  if (app.user_id === officerId) throw new ApplicationError("You cannot decide on your own application.", 403);
  if (action === "review") {
    if (app.status !== "submitted") throw new ApplicationError("Only submitted applications can be taken into review.", 409);
    await transaction((tx) => tx.query("update public.loan_applications set status = 'under_review', decided_by = $2 where id = $1", [applicationId, officerId]), officerId);
    return { status: "under_review" };
  }
  if (!reason || reason.length < 5) throw new ApplicationError("Give a reason of at least 5 characters for the decision.");
  if (!["submitted", "under_review"].includes(app.status)) throw new ApplicationError("This application has already been decided.", 409);
  const status = action === "approve" ? "approved" : "rejected";
  try {
    await transaction(
      (tx) => tx.query("update public.loan_applications set status = $2, decision_reason = $3, decided_by = $4 where id = $1", [applicationId, status, reason, officerId]),
      officerId,
    );
  } catch (err) {
    if (pgCode(err) === "23514") throw new ApplicationError("The applicant is no longer eligible (for example, their report expired), so this cannot be approved.", 409);
    throw new ApplicationError("Could not record the decision.", 500);
  }
  await notify(app.user_id, {
    type: `application.${status}`,
    title: status === "approved" ? `Application ${app.reference_no} approved` : `Application ${app.reference_no} not approved`,
    body: `Loan officer's note: ${reason}`,
    link: `/my-loans/${applicationId}`,
    dedupeKey: `application_${status}:${applicationId}`,
    email: true,
  }).catch(() => false);
  return { status };
}

/** Is this user a loan officer or admin? */
export async function staffRole(userId: string): Promise<"loan_officer" | "admin" | null> {
  const data = await sqlOne<{ role: string }>("select role from public.profiles where id = $1", [userId]);
  return data?.role === "loan_officer" || data?.role === "admin" ? data.role : null;
}
