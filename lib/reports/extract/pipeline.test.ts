import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runPipeline } from "./pipeline";

/**
 * Parity with the original Python report reader: test/fixtures/reports/expected.json
 * was produced by the Python pipeline (AI reading off) on the same synthetic PDFs.
 */
const dir = join(process.cwd(), "test/fixtures/reports");
const expected = JSON.parse(readFileSync(join(dir, "expected.json"), "utf8")) as Record<string, {
  password: string | null; status: string; bureau: string | null; source: string | null; credit_score: number | null; score_note: string | null;
  report_date: string | null; expires_at: string | null; confidence: number; accounts: number | null; enquiries: number | null; flags: string[];
  features: Record<string, unknown>; plan: string[]; factors: [string, string][];
}>;

describe.each(Object.entries(expected))("report pipeline: %s", (name, want) => {
  it("matches the Python reader", async () => {
    const r = await runPipeline(new Uint8Array(readFileSync(join(dir, `${name}.pdf`))), {
      password: want.password,
      profile: { full_name: "Asha Rao", dob: "1994-05-10", pan_masked: "XXXXX1234F", pan_hash: null },
      pepper: "test-pepper-0123456789",
      today: "2026-12-11",
    });
    expect(r.status).toBe(want.status);
    expect(r.bureau).toBe(want.bureau);
    expect(r.source).toBe(want.source);
    expect(r.credit_score).toBe(want.credit_score);
    expect(r.score_note).toBe(want.score_note);
    expect(r.report_date).toBe(want.report_date);
    expect(r.expires_at).toBe(want.expires_at);
    expect(r.confidence).toBeCloseTo(want.confidence, 3);
    expect(r.extracted?.accounts.length ?? null).toBe(want.accounts);
    expect(r.extracted?.enquiries.length ?? null).toBe(want.enquiries);
    expect(r.flags.map((f) => f.code).filter((c) => c !== "unusual_profile").sort()).toEqual(want.flags);
    for (const [key, value] of Object.entries(want.features)) {
      const got = r.derived_features[key];
      if (typeof value === "number" && typeof got === "number") expect(got, key).toBeCloseTo(value, 1);
      else expect(got, key).toEqual(value);
    }
    const insights = r.insights as { improvement_plan?: { action: string }[]; factors?: { key: string; status: string }[] };
    expect(insights.improvement_plan?.map((a) => a.action) ?? []).toEqual(want.plan);
    expect(insights.factors?.map((c) => [c.key, c.status]) ?? []).toEqual(want.factors);
  });
});

describe("report pipeline: errors", () => {
  it("asks for a password, then rejects a wrong one", async () => {
    const data = new Uint8Array(readFileSync(join(dir, "cibil-prime-protected.pdf")));
    const base = { profile: { full_name: null, dob: null, pan_masked: null, pan_hash: null }, pepper: "test-pepper-0123456789", today: "2026-12-11" };
    expect((await runPipeline(data, base)).error).toBe("password_required");
    expect((await runPipeline(data, { ...base, password: "wrong" })).error).toBe("wrong_password");
  });
  it("rejects something that is not a PDF", async () => {
    const r = await runPipeline(new TextEncoder().encode("hello"), { profile: { full_name: null, dob: null, pan_masked: null, pan_hash: null }, pepper: "x".repeat(20) });
    expect(r.error).toBe("unreadable");
  });
});
