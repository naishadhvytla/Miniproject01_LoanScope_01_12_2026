/**
 * Indian number and currency formatting (PRD §17): ₹ with en-IN digit
 * grouping (12,34,567) and Lakh / Crore labels.
 */

const LAKH = 1e5;
const CRORE = 1e7;

const inr0 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const grouped = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

/** ₹12,34,567 (whole rupees by default; pass paise=true for 2 decimals). */
export function formatINR(amount: number, { paise = false }: { paise?: boolean } = {}): string {
  return (paise ? inr2 : inr0).format(amount);
}

/** 12,34,567 without the currency symbol. */
export function formatNumberIN(value: number): string {
  return grouped.format(value);
}

/** Trim to at most 2 decimals and drop trailing zeros: 1.50 -> "1.5", 2.00 -> "2". */
function compact(value: number): string {
  return String(Number(value.toFixed(2)));
}

/**
 * Short Lakh/Crore label: ₹5 Lakh, ₹1.25 Crore, ₹75,000.
 * Amounts below one lakh are shown in full.
 */
export function formatLakhCrore(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  if (abs >= CRORE) return `${sign}₹${compact(abs / CRORE)} Crore`;
  if (abs >= LAKH) return `${sign}₹${compact(abs / LAKH)} Lakh`;
  return `${sign}${formatINR(abs)}`;
}

/** 10.5 -> "10.5%", 0.5 (ratio) handled by formatRatioPercent. */
export function formatPercent(value: number, digits = 2): string {
  return `${Number(value.toFixed(digits))}%`;
}

export function formatRatioPercent(ratio: number, digits = 0): string {
  return formatPercent(ratio * 100, digits);
}

/** "60 months (5 years)" style tenure label. */
export function formatTenure(months: number): string {
  if (months % 12 === 0) {
    const years = months / 12;
    return `${years} ${years === 1 ? "year" : "years"}`;
  }
  return `${months} months`;
}

/** Compact axis label: ₹50K, ₹5L, ₹1.2Cr. */
export function formatCompactINR(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 1e7) return `${sign}₹${compact(abs / 1e7)}Cr`;
  if (abs >= 1e5) return `${sign}₹${compact(abs / 1e5)}L`;
  if (abs >= 1e3) return `${sign}₹${compact(abs / 1e3)}K`;
  return `${sign}₹${Math.round(abs)}`;
}
