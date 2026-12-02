import type { ProductRules } from "@/lib/catalogue/rules";
import { formatINR, formatTenure } from "@/lib/format/inr";
import type { Condition, EligibilityStatus, ProductPrediction } from "./types";

/** Thresholds (docs/PLAN.md §0, PRD §7 step 3). */
export const APPROVAL_TARGET = 0.6;
export const CONDITIONAL_FLOOR = 0.45;

/**
 * Turn a prediction into a decision.
 *  - Eligible: approval ≥ 60% and risk not high, and the asked amount is safe.
 *  - Conditionally eligible: 45–60% with risk not high, or ≥ 60% with high
 *    risk, or a good profile asking for more than the safe amount.
 *  - Not eligible: otherwise, or when even the product's minimum is unsafe.
 */
export function decide(p: ProductPrediction, rules: ProductRules): { status: EligibilityStatus; conditions: Condition[] } {
  if (p.max_safe_amount < rules.min_amount) {
    return {
      status: "not_eligible",
      conditions: [
        {
          type: "change",
          text: `Your income and current EMIs support at most ${formatINR(p.max_safe_amount)}, below this loan's minimum of ${formatINR(rules.min_amount)}.`,
        },
      ],
    };
  }
  const prob = p.approval_prob;
  const high = p.risk_band === "high";
  let status: EligibilityStatus;
  if (prob >= APPROVAL_TARGET && !high) status = "eligible";
  else if ((prob >= CONDITIONAL_FLOOR && prob < APPROVAL_TARGET && !high) || (prob >= APPROVAL_TARGET && high)) status = "conditionally_eligible";
  else status = "not_eligible";

  const conditions: Condition[] = [];
  const tooMuch = p.requested_amount > p.max_safe_amount;
  if (tooMuch) {
    conditions.push({
      type: "lower_amount",
      text: `Borrow up to ${formatINR(p.max_safe_amount)} so the EMI stays affordable.`,
      amount: p.max_safe_amount,
    });
    if (status === "eligible") status = "conditionally_eligible";
  }
  if (status !== "eligible") {
    // Suggestions must not contradict the safe amount.
    const safe = p.counterfactuals.filter((cf) => !cf.changes.some((c) => c.feature === "requested_amount" && c.to_value > p.max_safe_amount));
    for (const cf of safe.slice(0, 2)) {
      conditions.push({ type: "change", text: describeChanges(cf.changes) + ` (approval chance about ${Math.round(cf.approval_prob * 100)}%).` });
    }
    if (status === "conditionally_eligible" || prob >= CONDITIONAL_FLOOR - 0.1) {
      conditions.push({ type: "co_applicant", text: "Adding an earning co-applicant (spouse or parent) can strengthen the application." });
    }
    if (high && !rules.secured) {
      conditions.push({ type: "secured_option", text: "A secured option such as a gold loan or loan against property usually has easier approval." });
    }
  }
  return { status, conditions };
}

/** "Lower the amount to ₹3,00,000 and extend the tenure to 4 years" */
export function describeChanges(changes: { feature: string; label: string; from_value: number | null; to_value: number }[]): string {
  const parts = changes.map((c) => {
    switch (c.feature) {
      case "requested_amount":
        return `borrow ${formatINR(c.to_value)} instead`;
      case "tenure_months":
        return `extend the tenure to ${formatTenure(c.to_value)}`;
      case "existing_emi":
        return c.to_value === 0 ? "close your current loans" : `bring your current EMIs down to ${formatINR(c.to_value)}`;
      case "credit_utilisation":
        return `keep card usage under ${Math.round(c.to_value * 100)}% of the limit`;
      case "enquiries_6m":
        return "avoid new loan applications for six months";
      default:
        return `change ${c.label.toLowerCase()}`;
    }
  });
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "Credit score" -> "credit score", but keep acronyms such as "EMIs". */
function lowerFirst(label: string | undefined): string | undefined {
  if (!label) return label;
  return /^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1);
}

/** Short, factual explanation of a result (deterministic; no LLM needed). */
export function narrative(name: string, status: EligibilityStatus, p: ProductPrediction): string {
  const chance = Math.round(p.approval_prob * 100);
  const strongest = lowerFirst(p.shap.positive[0]?.label);
  const weakest = lowerFirst(p.shap.negative[0]?.label);
  const opener =
    status === "eligible"
      ? `You look eligible for ${name}: lenders approve profiles like yours about ${chance}% of the time.`
      : status === "conditionally_eligible"
        ? `You may get ${name} with some changes: the approval chance is about ${chance}%.`
        : `${name} is unlikely right now: the approval chance is about ${chance}%.`;
  const why = [strongest && `What helps most: ${strongest}.`, weakest && `What holds you back: ${weakest}.`].filter(Boolean).join(" ");
  const money =
    p.max_safe_amount > 0
      ? `A safe amount is up to ${formatINR(p.max_safe_amount)}, likely at about ${p.predicted_rate.toFixed(2)}% a year.`
      : "";
  return [opener, why, money].filter(Boolean).join(" ");
}
