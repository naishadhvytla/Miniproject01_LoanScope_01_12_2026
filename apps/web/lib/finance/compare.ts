import { aprWithFees } from "./apr";

/** Loan comparison (PRD §10.7): up to 3 offers side by side. */
export type Offer = { label: string; principal: number; annualRatePct: number; months: number; feePct: number };

export function compareOffers(offers: Offer[]) {
  const rows = offers.slice(0, 3).map((o) => {
    const r = aprWithFees({ principal: o.principal, annualRatePct: o.annualRatePct, months: o.months, feePct: o.feePct });
    return {
      ...o,
      emi: r.emi,
      fees: r.fees,
      totalInterest: r.emi * o.months - o.principal,
      totalCost: r.totalCost,
      apr: r.apr,
    };
  });
  const cheapest = rows.reduce<number | null>((best, row, i) => (best === null || row.totalCost < rows[best]!.totalCost ? i : best), null);
  return { rows, cheapestIndex: cheapest };
}
