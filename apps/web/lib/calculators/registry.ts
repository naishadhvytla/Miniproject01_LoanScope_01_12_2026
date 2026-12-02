// The 8 calculators (PRD §10), in the order they are listed.
export const calculators = [
  { slug: "emi", title: "EMI calculator", summary: "Monthly EMI, total interest and the full repayment schedule." },
  { slug: "safe-loan", title: "Safe loan estimator", summary: "How much EMI and loan your budget can carry comfortably." },
  { slug: "interest-types", title: "Interest types", summary: "Flat vs reducing, fixed vs floating, simple vs compound, and APR." },
  { slug: "prepayment", title: "Prepayment calculator", summary: "Interest saved by paying extra: lower EMI or shorter tenure." },
  { slug: "balance-transfer", title: "Balance transfer", summary: "What you save by moving a loan to a lower rate, after fees." },
  { slug: "home-affordability", title: "Home loan affordability", summary: "Property price, down payment and RBI loan-to-value limits." },
  { slug: "compare", title: "Loan comparison", summary: "Compare up to 3 offers side by side, fees included." },
  { slug: "tax-benefit", title: "Tax benefit estimator", summary: "Indicative savings under Sec 24(b), 80C and 80E." },
] as const;

export type CalculatorSlug = (typeof calculators)[number]["slug"];
export const calculatorBySlug = (slug: CalculatorSlug) => calculators.find((c) => c.slug === slug)!;
