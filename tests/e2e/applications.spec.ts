import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { createConfirmedUser, db, signIn } from "./support/local";
import { completeProfile, signInAsCustomer, uploadReport } from "./support/reports";

// Milestone 7: apply, officer review, decisions.
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "application flows run on desktop only");
  test.setTimeout(180_000);
});

const CUSTOMER = "applicant.e2e@example.test";
const OFFICER = "officer.e2e@example.test";
let approvedAppId: string | null = null;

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
  await createConfirmedUser(OFFICER, { fullName: "Officer Test", role: "loan_officer" });
  const officerContext = await browser.newContext();
  const officerPage = await officerContext.newPage();
  await signIn(officerPage, OFFICER, "/login?next=/admin/applications", /\/admin\/applications$/);
  await officerPage.getByRole("link", { name: /^LS-\d{4}-\d{6}$/ }).first().click();
  await officerPage.goto(`/admin/applications/${appId}`);
  await expect(officerPage.getByRole("heading", { name: "Model assessment" })).toBeVisible();
  await officerPage.getByRole("button", { name: "Start review" }).click();
  await expect(officerPage.getByText("Under review").first()).toBeVisible();

  // Approval needs a reason.
  await officerPage.getByRole("button", { name: "Approve" }).click();
  await expect(officerPage.getByText(/Write a reason the applicant will see/)).toBeVisible();

  // If the report expires, approval is refused (server + database).
  const [link] = await db<{ report_id: string; expires_at: Date }>(
    `select r.id as report_id, r.expires_at from public.loan_applications a
       join public.eligibility_assessments e on e.id = a.assessment_id join public.credit_reports r on r.id = e.report_id
      where a.id = $1`,
    [appId],
  );
  await db("update public.credit_reports set expires_at = now() - interval '1 minute' where id = $1", [link!.report_id]);
  await officerPage.getByLabel("Decision reason").fill("Income and repayment history support this amount.");
  await officerPage.getByRole("button", { name: "Approve" }).click();
  await expect(officerPage.getByText(/no longer eligible/)).toBeVisible();
  await db("update public.credit_reports set expires_at = $2 where id = $1", [link!.report_id, link!.expires_at]);

  await officerPage.getByRole("button", { name: "Approve" }).click();
  await expect(officerPage.getByText("Approved: Income and repayment history support this amount.")).toBeVisible();
  await officerContext.close();

  // The customer sees the decision and the timeline.
  await page.goto(appUrl);
  await expect(page.getByText("Income and repayment history support this amount.").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Timeline" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel application" })).toHaveCount(0);

  // A watermarked sample agreement (Key Fact Statement) can be downloaded once approved.
  await expect(page.getByRole("link", { name: "Download sample loan agreement (PDF)" })).toBeVisible();
  const agreement = await page.request.get(`/api/applications/${appId}/agreement`);
  expect(agreement.status()).toBe(200);
  expect(agreement.headers()["content-type"]).toBe("application/pdf");
  expect((await agreement.body()).subarray(0, 5).toString()).toBe("%PDF-");
  const other = await page.request.get("/api/applications/00000000-0000-4000-8000-000000000000/agreement");
  expect(other.status()).toBe(404);
  approvedAppId = appId;
});

test("Milestone 8: disbursal, EMI schedule, payments, reminders and early warning", async ({ page, browser }) => {
  test.skip(!approvedAppId, "needs the approved application from the Milestone 7 test");
  const appId = approvedAppId!;

  // The officer disburses the approved loan (simulated): a 36-month schedule is created.
  const officerContext = await browser.newContext();
  const officerPage = await officerContext.newPage();
  await signIn(officerPage, OFFICER, `/login?next=/admin/applications/${appId}`, new RegExp(`/admin/applications/${appId}$`));
  await officerPage.getByRole("button", { name: "Disburse loan (simulated)" }).click();
  await expect(officerPage.getByText("Active").first()).toBeVisible();
  await officerContext.close();
  const [count] = await db<{ n: number }>("select count(*)::int as n from public.repayment_schedules where application_id = $1", [appId]);
  expect(count?.n).toBe(36);

  // The customer sees the schedule and pays EMI 1 with the test provider.
  await signIn(page, CUSTOMER, `/login?next=/repayments/${appId}`, new RegExp(`/repayments/${appId}$`));
  await expect(page.getByRole("heading", { name: "Schedule" })).toBeVisible();
  await expect(page.getByLabel("0% of the principal repaid")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Foreclosure quote" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Part-payment simulator" })).toBeVisible();

  // A failed payment changes nothing.
  await page.getByRole("button", { name: /^Pay EMI 1:/ }).click();
  await page.getByRole("button", { name: "Simulate a failed payment" }).click();
  await expect(page.getByText(/The test payment failed/)).toBeVisible();

  await page.getByRole("button", { name: /^Pay EMI 1:/ }).click();
  await page.getByRole("button", { name: "Complete test payment" }).click();
  await expect(page.getByText("EMI 1 paid.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pay EMI 2:/ })).toBeVisible();
  const [first] = await db<{ status: string }>("select status from public.repayment_schedules where application_id = $1 and month_no = 1", [appId]);
  expect(first?.status).toBe("paid");

  // Paying the same order twice is counted once (idempotent), and the amounts are locked.
  const [paid] = await db<{ order_id: string }>("select order_id from public.payments where application_id = $1 and status = 'paid'", [appId]);
  const again = await page.request.post("/api/payments/test", { data: { orderId: paid!.order_id, outcome: "success" } });
  expect((await again.json()).alreadyPaid).toBe(true);
  await expect(db("update public.repayment_schedules set emi = 1 where application_id = $1 and month_no = 2", [appId])).rejects.toThrow(/cannot be changed/);

  // Months later: EMIs 2 to 4 were missed. Simulate time passing by moving the schedule back.
  await db(`begin; set local session_replication_role = replica;
    update public.repayment_schedules set due_date = due_date - interval '5 months' where application_id = '${appId}';
    update public.loan_applications set disbursed_at = disbursed_at - interval '5 months' where id = '${appId}';
    commit;`);
  const cron = await page.request.post("/api/jobs/daily", { headers: { authorization: "Bearer wrong-secret-value-123" } });
  expect(cron.status()).toBe(401);
  const secret = readFileSync(".env.local", "utf8").match(/^CRON_SECRET=(.+)$/m)![1]!.trim();
  const job = await page.request.post("/api/jobs/daily", { headers: { authorization: `Bearer ${secret}` } });
  expect(job.ok()).toBe(true);
  const result = await job.json();
  expect(result.missed_reminders).toBeGreaterThanOrEqual(3);
  expect(result.high_risk).toBeGreaterThanOrEqual(1);
  expect(result.statements).toBeGreaterThanOrEqual(1);

  // Reminders and statements are not sent twice.
  const second = await (await page.request.post("/api/jobs/daily", { headers: { authorization: `Bearer ${secret}` } })).json();
  expect(second.missed_reminders).toBe(0);
  expect(second.statements).toBe(0);

  await page.reload();
  await expect(page.getByText(/EMIs overdue/)).toBeVisible();
  await expect(page.getByText(/Early warning: high chance of missing EMI/)).toBeVisible();

  await page.goto("/notifications");
  await expect(page.getByText("EMI 2 is overdue")).toBeVisible();
  await expect(page.getByText("You may find your next EMI hard to pay")).toBeVisible();
  await expect(page.getByText("EMI 1 paid")).toBeVisible();
  await expect(page.getByText(/statement for loan LS-/).first()).toBeVisible();
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByText("You're all caught up.")).toBeVisible();
});

test("customers cannot reach the officer area", async ({ page }) => {
  await signInAsCustomer(page, "nostaff.e2e@example.test");
  const res = await page.goto("/admin/applications");
  expect(res?.status()).toBe(404);
  const api = await page.request.post("/api/admin/applications/00000000-0000-4000-8000-000000000000/decision", { data: { action: "approve", reason: "nope nope" } });
  expect(api.status()).toBe(403);
});
