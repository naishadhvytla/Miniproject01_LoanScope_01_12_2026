import { describe, expect, it } from "vitest";
import { monthLabel, statementText } from "./statement";

describe("monthly statement", () => {
  it("labels the month", () => {
    expect(monthLabel("2026-11")).toBe("November 2026");
  });

  it("summarises payments, balance, overdue and the next EMI", () => {
    const s = statementText({ referenceNo: "LS-1", month: "2026-11", paidCount: 1, paidAmount: 9893.4, outstanding: 250000, overdueCount: 1, nextDue: { date: "2026-12-10", amount: 9893 } });
    expect(s.title).toBe("November 2026 statement for loan LS-1");
    expect(s.body).toContain("you paid 1 EMI totalling ₹9,893");
    expect(s.body).toContain("Principal outstanding: ₹2,50,000");
    expect(s.body).toContain("1 EMI is overdue");
    expect(s.body).toContain("Next EMI: ₹9,893 due on 2026-12-10");
  });

  it("handles a month with no payments and a repaid loan", () => {
    expect(statementText({ referenceNo: "LS-2", month: "2026-10", paidCount: 0, paidAmount: 0, outstanding: 0, overdueCount: 0, nextDue: null }).body).toBe(
      "No EMIs were paid in October 2026. Principal outstanding: ₹0. Your loan is fully repaid.",
    );
  });
});
