import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildAgreementPdf, rupees } from "./agreement";

const input = {
  referenceNo: "LS-2026-000123", borrowerName: "Asha Rao", productName: "Personal Loan", amount: 300000, rate: 11.5, rateType: "fixed" as const,
  tenureMonths: 36, emi: 9893, processingFee: 5900, apr: 12.4, firstEmiDate: "2027-01-10", approvedOn: "2026-12-03T10:00:00Z", purpose: "home_renovation",
};

describe("sample loan agreement", () => {
  it("formats rupees with Indian grouping and no rupee glyph", () => {
    expect(rupees(1234567.4)).toBe("Rs. 12,34,567");
  });

  it("builds a watermarked PDF with the key facts", async () => {
    const bytes = await buildAgreementPdf(input);
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(doc.getSubject()).toContain("SAMPLE");
    expect(doc.getTitle()).toContain("LS-2026-000123");
  });

  it("handles names outside ASCII and a floating rate", async () => {
    const bytes = await buildAgreementPdf({ ...input, borrowerName: "Ásha Rão", rateType: "floating", apr: null, firstEmiDate: null });
    expect(bytes.byteLength).toBeGreaterThan(1000);
  });
});
