import { expect, test } from "@playwright/test";
import { profileByEmail } from "./support/local-supabase";
import { completeProfile, signInAsCustomer, uploadReport } from "./support/reports";

const ELIG_EMAIL = "eligibility.e2e@example.test";

// Milestone 6: eligibility engine and dashboard.
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "eligibility flows run on desktop only");
  test.setTimeout(150_000);
});

test("eligibility is locked without a complete profile and a valid report", async ({ page }) => {
  await signInAsCustomer(page, ELIG_EMAIL);
  await page.goto("/eligibility");
  await expect(page.getByRole("heading", { name: "Eligibility is locked" })).toBeVisible();
  await expect(page.locator("#main").getByRole("link", { name: "Complete profile" })).toBeVisible();
  await expect(page.locator("#main").getByRole("link", { name: "Upload credit report" })).toBeVisible();

  // The API refuses too.
  const res = await page.request.post("/api/eligibility", { data: {} });
  expect(res.status()).toBe(409);
  expect((await res.json()).locks.map((l: { code: string }) => l.code)).toEqual(["profile_incomplete", "no_valid_report"]);
});

test("Milestone 6 acceptance: a prime applicant sees results, reasons and what would help", async ({ page }) => {
  const userId = await signInAsCustomer(page, ELIG_EMAIL);
  await completeProfile(userId);
  await uploadReport(page, "cibil-prime.pdf");
  await expect(page.getByText("Valid for eligibility for")).toBeVisible();

  await page.goto("/eligibility");
  await page.getByRole("button", { name: "Check my eligibility" }).click();
  await expect(page.getByRole("heading", { name: "Recommended for you" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("heading", { name: /^Eligible \(\d+\)$/ })).toBeVisible();
  // Business loans are for the self-employed, so they fail the rules for a salaried applicant.
  await expect(page.getByRole("heading", { name: /^Not eligible right now/ })).toBeVisible();

  // Detail page: explanation, metrics and a re-check at another amount.
  await page.goto("/eligibility/personal-loan");
  await expect(page.getByRole("heading", { name: "Why this result" })).toBeVisible();
  await expect(page.getByText("Approval chance")).toBeVisible();
  await page.getByLabel("Loan amount (₹)").fill("3000000");
  await page.getByLabel("Tenure (months)").fill("24");
  await page.getByRole("button", { name: "Check this amount" }).click();
  await expect(page.getByText("EMI for ₹30,00,000 over 2 years")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "What would help" })).toBeVisible();

  // Gate failures are explained.
  await page.goto("/eligibility/business-loan");
  await expect(page.getByRole("heading", { name: "Rules you don't meet yet" })).toBeVisible();
  await expect(page.getByText(/This loan is for self-employed/)).toBeVisible();

  // Dashboard summarises it all.
  await page.goto("/dashboard");
  await expect(page.getByLabel("Credit score 782 out of 900, Excellent")).toBeVisible();
  await expect(page.getByText(/of \d+ loans you look eligible for/)).toBeVisible();
  const profile = await profileByEmail(ELIG_EMAIL);
  expect(profile?.completeness).toBe(100);

  // Checking again with identical inputs reuses the stored results.
  const again = await page.request.post("/api/eligibility", { data: {} });
  expect(again.status()).toBe(200);
  const body = (await again.json()) as { results: { reused: boolean }[] };
  expect(body.results.length).toBeGreaterThan(40);
  expect(body.results.every((r) => r.reused)).toBe(true);
});
