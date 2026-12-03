import model from "./models/early-warning.json";

/**
 * EMI-miss early warning (PRD §9), exported from training/training/early_warning.py.
 * Logistic regression on standardised features; each feature's contribution
 * to the log-odds is coef × z, which is what we show as "why".
 */
export const EW_FEATURES = model.features as readonly string[];
export const EW_MODEL_VERSION = model.version;

export type EarlyWarningInput = {
  months_on_book: number;
  missed_ratio: number;
  late_ratio: number;
  avg_days_late: number;
  partial_count: number;
  currently_overdue: number;
  emi_to_income: number;
  default_prob: number;
  days_since_payment: number;
};

export type EarlyWarning = {
  missProb: number;
  band: "low" | "medium" | "high";
  /** Features that raise the risk most, largest first. */
  factors: { feature: string; contribution: number }[];
};

export function earlyWarning(input: EarlyWarningInput): EarlyWarning {
  let logit = model.intercept;
  const contributions = EW_FEATURES.map((name, i) => {
    const z = ((input as Record<string, number>)[name]! - model.mean[i]!) / model.scale[i]!;
    const c = model.coef[i]! * z;
    logit += c;
    return { feature: name, contribution: Math.round(c * 1000) / 1000 };
  });
  const missProb = 1 / (1 + Math.exp(-logit));
  const band = missProb >= model.bands.high ? "high" : missProb >= model.bands.medium ? "medium" : "low";
  return {
    missProb,
    band,
    factors: contributions.filter((c) => c.contribution > 0.05).sort((a, b) => b.contribution - a.contribution).slice(0, 3),
  };
}

/** Plain-language labels for the factors. */
export const EW_FACTOR_LABELS: Record<string, string> = {
  months_on_book: "A new loan with little repayment history yet",
  missed_ratio: "Missed instalments in the past",
  late_ratio: "Instalments often paid after the due date",
  avg_days_late: "Payments made many days late",
  partial_count: "Instalments only partly paid",
  currently_overdue: "An instalment is overdue right now",
  emi_to_income: "The EMI is a large share of income",
  default_prob: "Higher credit risk at the time of applying",
  days_since_payment: "A long time since the last payment",
};
