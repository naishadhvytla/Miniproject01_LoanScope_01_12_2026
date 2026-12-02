import { expect, test } from "@playwright/test";
import { admin, deleteUsersMatching, magicLinkPath } from "./support/local-supabase";
import { completeProfile, signInAsCustomer, uploadReport } from "./support/reports";

// Milestone 7: apply, officer review, decisions.
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "application flows run on desktop only");
  test.setTimeout(180_000);
});

const CUSTOMER = "applicant.e2e@example.test";
const OFFICER = "officer.e2e@example.test";

test("Milestone 7 acceptance: apply, officer review and approval", async ({ page, browser }) => {
  const userId = await signInAsCustomer(page, CUSTOMER);
  await completeProfile(userId);
  await uploadReport(page, "cibil-prime.pdf");
  await expect(page.getByText("Valid for eligibility for")).toBeVisible();

  // Check one product at a chosen amount, then apply.
  await page.goto("/eligibility/personal-loan");
  await page.getByRole("button", { name: "Check my eligibility" }).click();
  await page.getByLabel("Loan amount (₹)").fill("300000");
  await page.getByLabel("Tenure (months)").fill("36");
  await page.getByRole("button", { name: "Check this amount" }).click();
  await expect(page.getByText("EMI for ₹3,00,000 over 3 years")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Apply for this loan" }).click();

  await expect(page.getByRole("heading", { name: "Apply for Personal Loan" })).toBeVisible();
  await expect(page.getByLabel("Loan amount (₹)")).toHaveValue("300000");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Choose what the loan is for.")).toBeVisible();
  await page.getByLabel("What is the loan for?").selectOption("home_renovation");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Review before you submit" })).toBeVisible();
  await expect(page.getByText("APR (true yearly cost)")).toBeVisible();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByText("Application submitted")).toBeVisible({ timeout: 30_000 });
  const appUrl = page.url().replace(/\?.*$/, "");
  const appId = appUrl.split("/").pop()!;

  // Business loans are not open to salaried applicants: the API refuses.
  const refused = await page.request.post("/api/applications", {
    data: { productSlug: "business-loan", amount: 500000, tenureMonths: 24, purpose: "business", action: "submit" },
  });
  expect(refused.status()).toBe(409);

  // A loan officer reviews it.
  await deleteUsersMatching({ email: OFFICER });
  const { data: officer } = await admin.auth.admin.createUser({ email: OFFICER, email_confirm: true });
  await admin.from("profiles").update({ role: "loan_officer", full_name: "Officer Test" }).eq("id", officer.user!.id);
  const officerContext = await browser.newContext();
  const officerPage = await officerContext.newPage();
  await officerPage.goto(await magicLinkPath(OFFICER, "/admin/applications"));
  await officerPage.getByRole("link", { name: /^LS-\d{4}-\d{6}$/ }).first().click();
  await officerPage.goto(`/admin/applications/${appId}`);
  await expect(officerPage.getByRole("heading", { name: "Model assessment" })).toBeVisible();
  await officerPage.getByRole("button", { name: "Start review" }).click();
  await expect(officerPage.getByText("Under review").first()).toBeVisible();

  // Approval needs a reason.
  await officerPage.getByRole("button", { name: "Approve" }).click();
  await expect(officerPage.getByText(/Write a reason the applicant will see/)).toBeVisible();

  // If the report expires, approval is refused (server + database).
  const { data: app } = await admin.from("loan_applications").select("assessment_id").eq("id", appId).single();
  const { data: assessment } = await admin.from("eligibility_assessments").select("report_id").eq("id", app!.assessment_id!).single();
  const { data: report } = await admin.from("credit_reports").select("expires_at").eq("id", assessment!.report_id).single();
  await admin.from("credit_reports").update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", assessment!.report_id);
  await officerPage.getByLabel("Decision reason").fill("Income and repayment history support this amount.");
  await officerPage.getByRole("button", { name: "Approve" }).click();
  await expect(officerPage.getByText(/no longer eligible/)).toBeVisible();
  await admin.from("credit_reports").update({ expires_at: report!.expires_at }).eq("id", assessment!.report_id);

  await officerPage.getByRole("button", { name: "Approve" }).click();
  await expect(officerPage.getByText("Approved: Income and repayment history support this amount.")).toBeVisible();
  await officerContext.close();

  // The customer sees the decision and the timeline.
  await page.goto(appUrl);
  await expect(page.getByText("Income and repayment history support this amount.").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Timeline" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel application" })).toHaveCount(0);
});

test("customers cannot reach the officer area", async ({ page }) => {
  await signInAsCustomer(page, "nostaff.e2e@example.test");
  const res = await page.goto("/admin/applications");
  expect(res?.status()).toBe(404);
  const api = await page.request.post("/api/admin/applications/00000000-0000-4000-8000-000000000000/decision", { data: { action: "approve", reason: "nope nope" } });
  expect(api.status()).toBe(403);
});
