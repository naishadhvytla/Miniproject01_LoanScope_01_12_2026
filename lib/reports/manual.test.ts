import { describe, expect, it } from "vitest";
import { deriveFeatures } from "./extract/features";
import { manualFeatures, manualFiguresSchema } from "./manual";

const figures = {
  bureau: "cibil", total_accounts: "5", active_accounts: "3", secured_accounts: "2", total_outstanding: "450000", total_existing_emi: "18500",
  total_overdue: "0", credit_utilisation_pct: "", max_dpd_12m: "0", max_dpd_24m: "30", dpd_30_plus_24m: "1", written_off_count: "0",
  settled_count: "0", enquiries_6m: "2", enquiries_12m: "3", credit_age_months: "72",
};

describe("officer-entered report figures", () => {
  it("produce every feature the automatic reader produces", () => {
    const m = manualFiguresSchema.parse(figures);
    const fromReader = deriveFeatures({ addresses: [], accounts: [], enquiries: [] });
    expect(Object.keys(manualFeatures(m, 760)).sort()).toEqual(Object.keys(fromReader).sort());
  });

  it("fill missing detail cautiously", () => {
    const f = manualFeatures(manualFiguresSchema.parse({ ...figures, max_dpd_12m: "45", max_dpd_24m: "95", dpd_30_plus_24m: "0", credit_utilisation_pct: "42.5" }), 700);
    expect(f).toMatchObject({
      credit_score: 700, has_score: true, closed_accounts: 2, unsecured_accounts: 3, secured_share: 0.4, credit_utilisation: 0.425,
      dpd_30_plus_12m: 1, dpd_60_plus_24m: 1, dpd_90_plus_24m: 1, recent_delinquency: true, enquiries_3m: 2, thin_file: false,
    });
    expect(manualFeatures(manualFiguresSchema.parse({ ...figures, total_accounts: "0", active_accounts: "0", secured_accounts: "0" }), null)).toMatchObject({ thin_file: true, has_score: false, secured_share: 0 });
  });

  it("reject impossible combinations with a clear message", () => {
    const bad = manualFiguresSchema.safeParse({ ...figures, active_accounts: "9" });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toBe("Active accounts cannot exceed total accounts.");
    expect(manualFiguresSchema.safeParse({ ...figures, total_overdue: "-5" }).error?.issues[0]?.message).toBe("Total overdue cannot be negative.");
    expect(manualFiguresSchema.safeParse({ ...figures, bureau: "acme" }).error?.issues[0]?.message).toBe("Choose the bureau.");
  });
});
