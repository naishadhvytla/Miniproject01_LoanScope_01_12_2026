/**
 * Report insights (PRD §5.3): score band, factor cards and an improvement plan.
 * Computed deterministically from the derived features, so the facts are always
 * right. An optional AI summary rephrases those facts; it never adds new ones.
 */
import { formatINR } from "@/lib/format/inr";
import type { Features } from "./types";

export type FactorCard = { key: string; title: string; impact: "high" | "medium" | "low"; status: "good" | "fair" | "poor" | "neutral"; value?: string; explanation: string };
export type PlanAction = { priority: number; action: string; why: string; estimated_effect: string };
export type Insights = { score_band: string; factors: FactorCard[]; improvement_plan: PlanAction[]; summary: string | null; summary_source: "ai" | null };

const num = (v: unknown) => Number(v ?? 0) || 0;

export function scoreBand(score: number | null | undefined): string {
  if (score == null) return "no_score";
  if (score < 600) return "poor";
  if (score < 650) return "fair";
  if (score < 750) return "good";
  return "excellent";
}

export function factorCards(f: Features): FactorCard[] {
  const cards: FactorCard[] = [];
  const late12 = num(f.dpd_30_plus_12m);
  const late24 = num(f.dpd_30_plus_24m);
  const max24 = num(f.max_dpd_24m);
  if (late24 === 0) cards.push({ key: "payment_history", title: "Payment history", impact: "high", status: "good", explanation: "No payment was 30 or more days late in the last 2 years. This is the biggest factor in your score." });
  else if (late12 === 0) cards.push({ key: "payment_history", title: "Payment history", impact: "high", status: "fair", explanation: `${late24} late payment(s) in the last 2 years, but none in the last 12 months. Keep it that way.` });
  else cards.push({ key: "payment_history", title: "Payment history", impact: "high", status: "poor", explanation: `${late12} payment(s) were 30+ days late in the last 12 months (worst: ${max24} days). Lenders weigh recent delays heavily.` });

  const util = f.credit_utilisation;
  if (util == null) {
    cards.push({ key: "utilisation", title: "Credit card usage", impact: "high", status: "neutral", explanation: "No open credit card, so card usage does not affect your score right now." });
  } else {
    const pct = Math.round(Number(util) * 100);
    cards.push({ key: "utilisation", title: "Credit card usage", impact: "high", status: pct <= 30 ? "good" : pct <= 50 ? "fair" : "poor", value: `${pct}%`, explanation: `You are using ${pct}% of your card limits. Below 30% is considered healthy.` });
  }

  const age = num(f.credit_age_months);
  const years = Math.floor(age / 12);
  const months = age % 12;
  const ageLabel = years ? `${years} yr ${months} mo` : `${months} months`;
  cards.push({ key: "credit_age", title: "Credit age", impact: "medium", status: age >= 60 ? "good" : age >= 24 ? "fair" : "poor", value: ageLabel, explanation: `Your oldest account is ${ageLabel} old. A longer history gives lenders more to go on.` });

  const secured = num(f.secured_accounts);
  const unsecured = num(f.unsecured_accounts);
  cards.push({
    key: "credit_mix",
    title: "Credit mix",
    impact: "low",
    status: secured && unsecured ? "good" : secured + unsecured ? "fair" : "poor",
    value: `${secured} secured, ${unsecured} unsecured`,
    explanation: "A mix of secured loans (home, vehicle, gold) and unsecured credit shows you can handle different kinds of credit.",
  });

  const enq6 = num(f.enquiries_6m);
  cards.push({ key: "enquiries", title: "Recent applications", impact: "medium", status: enq6 <= 1 ? "good" : enq6 <= 3 ? "fair" : "poor", value: `${enq6} in 6 months`, explanation: `${enq6} lender enquiries in the last 6 months. Many applications in a short time can lower your score.` });
  return cards;
}

/** Prioritised actions with an indicative score effect (most impact first). */
export function improvementPlan(f: Features): PlanAction[] {
  const actions: PlanAction[] = [];
  const overdue = num(f.total_overdue);
  if (overdue > 0) actions.push({ priority: 1, action: `Clear the ${formatINR(overdue)} that is overdue now`, why: "Overdue amounts are reported every month until paid and keep pulling your score down.", estimated_effect: "Stops further damage; +20 to +40 points over 3–6 months" });
  if (f.recent_delinquency) actions.push({ priority: 2, action: "Set up auto-debit for every EMI and card bill", why: "A recent late payment hurts most. Six clean months in a row starts the recovery.", estimated_effect: "+15 to +30 points over 6 months" });
  const util = f.credit_utilisation;
  if (util != null && Number(util) > 0.3) {
    const pct = Math.round(Number(util) * 100);
    actions.push({ priority: 3, action: `Bring card usage from ${pct}% to below 30%`, why: "Pay down card balances before the statement date, or ask for a higher limit.", estimated_effect: "+20 to +40 points within 1–2 billing cycles" });
  }
  if (num(f.settled_count) || num(f.written_off_count)) actions.push({ priority: 4, action: "Close settled or written-off accounts fully", why: "Pay the remaining amount and ask the lender to report the account as closed. 'Settled' stays visible to new lenders.", estimated_effect: "Improves approval chances more than the score itself" });
  if (num(f.enquiries_6m) >= 3) actions.push({ priority: 5, action: "Pause new loan or card applications for 6 months", why: "Each application adds an enquiry. Use LoanScope to check eligibility first instead.", estimated_effect: "+5 to +15 points as enquiries age" });
  if (f.thin_file) actions.push({ priority: 6, action: "Build a credit history with a small secured card or loan", why: "With little or no history there is nothing for lenders to score. Pay it in full every month.", estimated_effect: "A score usually appears after 6 months of activity" });
  if (num(f.credit_age_months) >= 12 && !f.thin_file) actions.push({ priority: 7, action: "Keep your oldest credit card open", why: "Closing old accounts shortens your credit history.", estimated_effect: "Protects your score" });
  return actions.sort((a, b) => a.priority - b.priority).map((a, i) => ({ ...a, priority: i + 1 }));
}

export function buildInsights(features: Features): Insights {
  return { score_band: scoreBand(features.credit_score as number | null), factors: factorCards(features), improvement_plan: improvementPlan(features), summary: null, summary_source: null };
}
