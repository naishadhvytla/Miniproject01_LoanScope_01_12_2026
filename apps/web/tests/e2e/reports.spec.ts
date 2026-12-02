import { expect, test } from "@playwright/test";
import { admin, deleteUsersMatching, magicLinkPath, profileByPhone, TEST_PHONES } from "./support/local-supabase";
import { ASHA, signInAsCustomer, uploadReport } from "./support/reports";

// Milestone 4: upload -> ML extraction -> verification -> insights.
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "report flows run on desktop only");
  test.setTimeout(120_000);
});

test("a genuine CIBIL report is analysed and explained", async ({ page }) => {
  await signInAsCustomer(page, TEST_PHONES.signup);
  await uploadReport(page, "cibil-prime.pdf");

  await expect(page.getByText("Valid for eligibility for")).toBeVisible();
  await expect(page.getByLabel("Credit score 782 out of 900, Excellent")).toBeVisible();
  await expect(page.getByRole("heading", { name: "What affects your score" })).toBeVisible();
  await expect(page.getByText("You are using 18% of your card limits.")).toBeVisible();
  await expect(page.getByRole("rowheader", { name: /SAMPLE FINANCE LTD/ }).first()).toBeVisible();
  await expect(page.getByText("SAMPLE BANK TWO")).toBeVisible(); // enquiry

  // Existing EMIs were filled in from the report (₹10,747 loan + 5% of ₹36,000 card balance).
  const profile = await profileByPhone(TEST_PHONES.signup);
  expect(profile?.existing_emis).toBe(12547);

  // Printable summary
  await page.getByRole("link", { name: "Download summary (PDF)" }).click();
  await expect(page.getByRole("heading", { name: "Credit report summary" })).toBeVisible();
});

test("a password-protected PDF asks for the password and then works", async ({ page }) => {
  await signInAsCustomer(page, TEST_PHONES.signup);
  await uploadReport(page, "cibil-prime-protected.pdf", "10051994");
  await expect(page.getByLabel("Credit score 782 out of 900, Excellent")).toBeVisible();
});

test("Milestone 4 acceptance: a mismatched name sends the report to review", async ({ page }) => {
  await signInAsCustomer(page, TEST_PHONES.signup, { ...ASHA, full_name: "Priya Sharma" });
  await uploadReport(page, "cibil-prime.pdf");
  await expect(page.getByText("A LoanScope officer is reviewing this report")).toBeVisible();
  await expect(page.getByText("The name on the report does not match the name in your profile.")).toBeVisible();
});

test("an old report is marked expired", async ({ page }) => {
  await signInAsCustomer(page, TEST_PHONES.signup);
  await uploadReport(page, "cibil-expired.pdf");
  await expect(page.getByText("This report is too old")).toBeVisible();
});

test("an edited report goes to review", async ({ page }) => {
  await signInAsCustomer(page, TEST_PHONES.signup);
  await uploadReport(page, "cibil-tampered.pdf");
  await expect(page.getByText("The file was saved by a PDF editing tool, not downloaded from a bureau.")).toBeVisible();
});

test("a thin-file CRIF report shows 'no score yet'", async ({ page }) => {
  await signInAsCustomer(page, TEST_PHONES.signup, { full_name: "Ravi Kumar", dob: "2003-08-21", pan: "FGHIJ5678K" });
  await uploadReport(page, "crif-thin.pdf");
  await expect(page.getByText("No score yet (new to credit)")).toBeVisible();
  await expect(page.getByText("Build a credit history with a small secured card or loan")).toBeVisible();
});

test("consent is required before uploading", async ({ page }) => {
  await signInAsCustomer(page, TEST_PHONES.signup, ASHA, { consents: false });
  await page.goto("/credit-report/upload");
  await expect(page.getByRole("heading", { name: "Your consent" })).toBeVisible();
  await page.getByLabel("I give these three consents.", { exact: false }).check();
  await page.getByRole("button", { name: "Continue to upload" }).click();
  await expect(page.getByRole("heading", { name: "Your report" })).toBeVisible();
});

test("a user without a verified phone cannot upload", async ({ page }) => {
  const email = "nophone@example.test";
  await deleteUsersMatching({ email });
  const { data: created } = await admin.auth.admin.createUser({ email, email_confirm: true });
  const userId = created.user!.id;
  await page.goto(await magicLinkPath(email, "/credit-report/upload"));
  await expect(page.getByRole("heading", { name: "First, verify your mobile number" })).toBeVisible();
  // The API refuses too, whatever the browser does.
  // (A path in the user's own folder, so the request reaches the phone check.)
  const res = await page.request.post("/api/credit-reports", {
    data: { storagePath: `${userId}/00000000-0000-4000-8000-000000000000.pdf` },
  });
  expect(res.status()).toBe(403);
  expect((await res.json()).error).toBe("Verify your mobile number before uploading a report.");
});

test("the ML callback refuses requests without the shared secret", async ({ request }) => {
  const res = await request.post("/api/ml/report-result", { data: { report_id: "00000000-0000-0000-0000-000000000000" } });
  expect(res.status()).toBe(401);
});

test("the report page does not scroll sideways on a phone", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await signInAsCustomer(page, TEST_PHONES.other, { full_name: "Meera Iyer", dob: "1988-11-02", pan: "KLMNO9012P" });
  await uploadReport(page, "experian-delinquent.pdf");
  await expect(page.getByRole("heading", { name: "Payment history, last 24 months" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
  await context.close();
});
