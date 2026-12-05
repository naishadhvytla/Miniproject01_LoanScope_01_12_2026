import { expect, test } from "@playwright/test";
import { createConfirmedUser, db, signIn } from "./support/local";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { ASHA, signInAsCustomer, uploadReport } from "./support/reports";

// Milestone 10: the admin and loan-officer portal.
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "admin flows run on desktop only");
  test.setTimeout(180_000);
});

const CUSTOMER = "admin-customer.e2e@example.test";
const OFFICER = "admin-officer.e2e@example.test";
const ADMIN = "admin-admin.e2e@example.test";

test("officer reviews a flagged credit report side by side with the PDF and accepts it", async ({ page, browser }) => {
  // The name on the report does not match the profile, so it goes to review.
  await signInAsCustomer(page, CUSTOMER, { ...ASHA, full_name: "Priya Sharma" });
  await uploadReport(page, "cibil-prime.pdf");
  await expect(page.getByText("A LoanScope officer is reviewing this report")).toBeVisible();
  const reportId = page.url().split("/").pop()!;

  // Customers cannot fetch the stored file through the staff endpoint.
  expect((await page.request.get(`/api/admin/reports/${reportId}/file`)).status()).toBe(403);

  await createConfirmedUser(OFFICER, { fullName: "Officer Review", role: "loan_officer" });
  const ctx = await browser.newContext();
  const officer = await ctx.newPage();
  await signIn(officer, OFFICER, "/login?next=/admin/reports", /\/admin\/reports$/);
  await officer.getByRole("link", { name: "Priya Sharma" }).first().click();
  await expect(officer.getByRole("heading", { name: "Review credit report" })).toBeVisible();
  await expect(officer.getByText("The name on the report does not match the name in your profile.")).toBeVisible();
  await expect(officer.getByTitle("Uploaded credit report PDF")).toBeVisible();
  const file = await officer.request.get(`/api/admin/reports/${reportId}/file`);
  expect(file.headers()["content-type"]).toBe("application/pdf");
  expect((await file.body()).subarray(0, 5).toString()).toBe("%PDF-");

  // Notes are required.
  await officer.getByRole("button", { name: "Accept report" }).click();
  await expect(officer.getByText("Write a short note on what you checked.")).toBeVisible();
  await officer.getByLabel("Credit score").fill("771");
  await officer.getByLabel("Review notes").fill("Name differs by marriage; PAN and date of birth match the PDF.");
  await officer.getByRole("button", { name: "Accept report" }).click();
  await expect(officer.getByText("Reviewed: analysed")).toBeVisible();
  await ctx.close();

  const [row] = await db<{ status: string; credit_score: number; reviewed_by: string | null; expires_at: string }>(
    "select status, credit_score, reviewed_by, expires_at from public.credit_reports where id = $1",
    [reportId],
  );
  expect(row?.status).toBe("analysed");
  expect(row?.credit_score).toBe(771);
  expect(row?.reviewed_by).not.toBeNull();
  const audit = await db<{ action: string }>("select action from public.audit_logs where entity_id = $1 order by created_at", [reportId]);
  expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["credit_report.file_viewed", "credit_report.review_accept"]));

  // The customer is told and can now check eligibility.
  await page.reload();
  await expect(page.getByText(/Valid for eligibility for/)).toBeVisible();
  await page.goto("/notifications");
  await expect(page.getByText("Your credit report is verified")).toBeVisible();

  // Customers cannot review reports themselves.
  const again = await page.request.post(`/api/admin/reports/${reportId}/review`, { data: { action: "reject", notes: "trying again" } });
  expect(again.status()).toBe(403);
});

test("officer answers a support ticket and the customer is notified", async ({ page, browser }) => {
  await signIn(page, CUSTOMER);
  await db("delete from public.support_tickets where user_id = (select id from public.profiles where email = $1)", [CUSTOMER]);
  const created = await page.request.post("/api/support", { data: { subject: "Question about my EMI date", body: "Can I move my EMI date to the 5th of each month?" } });
  expect(created.ok()).toBe(true);

  const ctx = await browser.newContext();
  const officer = await ctx.newPage();
  await signIn(officer, OFFICER, "/login?next=/admin/support", /\/admin\/support$/);
  const ticket = officer.getByRole("article", { name: "Question about my EMI date" });
  await expect(ticket).toBeVisible();
  await ticket.getByLabel("Reply").fill("Yes. Write to us after your next EMI and we will move it to the 5th.");
  await ticket.getByRole("button", { name: "Send reply" }).click();
  await expect(officer.getByRole("article", { name: "Question about my EMI date" })).toHaveCount(0);
  await officer.getByRole("link", { name: "Resolved" }).click();
  await expect(officer.getByText("Yes. Write to us after your next EMI")).toBeVisible();

  // Officers do not see admin-only areas.
  await expect(officer.getByRole("link", { name: "Products" })).toHaveCount(0);
  expect((await officer.goto("/admin/products"))?.status()).toBe(404);
  const patch = await officer.request.patch("/api/admin/products/personal-loan", { data: { description: "x".repeat(20), active: true, rules: "{}" } });
  expect(patch.status()).toBe(403);
  await ctx.close();

  await page.goto("/notifications");
  await expect(page.getByText("Reply from a loan officer: Question about my EMI date")).toBeVisible();
});

test("admin: overview, products, knowledge base, models, audit log and users", async ({ page }) => {
  const adminId = await createConfirmedUser(ADMIN, { fullName: "Admin Test", role: "admin" });
  await signIn(page, ADMIN, "/login?next=/admin", /\/admin$/);

  // Overview KPIs and the daily job.
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Eligibility rate")).toBeVisible();
  await expect(page.getByText("EMI collection rate")).toBeVisible();
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByText("Done.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Last run .*\(admin\)/)).toBeVisible();

  // Products: invalid rules are refused; a valid edit is saved and reaches the public page.
  const [original] = await db<{ description: string }>("select description from public.loan_products where slug = 'personal-loan'");
  await page.goto("/admin/products");
  await page.locator("#main").getByRole("link", { name: "Personal Loan", exact: true }).click();
  const rules = await page.getByLabel("Eligibility rules (JSON)").inputValue();
  await page.getByLabel("Eligibility rules (JSON)").fill(rules.replace(/"min_amount": \d+/, '"min_amount": 99999999999'));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/min_amount must not exceed max_amount/)).toBeVisible();
  await page.getByLabel("Eligibility rules (JSON)").fill("{ not json");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("The rules are not valid JSON.")).toBeVisible();
  await page.getByLabel("Eligibility rules (JSON)").fill(rules);
  const edited = `${original!.description} Admin-edited for the e2e test.`;
  await page.getByLabel("Description").fill(edited);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/Saved\. The public page/)).toBeVisible();
  const [kb] = await db<{ n: number }>(
    "select count(*)::int as n from public.kb_chunks c join public.kb_documents d on d.id = c.document_id where d.slug = 'product-personal-loan' and c.content like '%Admin-edited for the e2e test%'",
  );
  expect(kb?.n).toBeGreaterThan(0);
  await page.goto("/loans/personal-loan/personal-loan");
  await expect(page.getByText("Admin-edited for the e2e test.").first()).toBeVisible();
  await db("update public.loan_products set description = $1 where slug = 'personal-loan'", [original!.description]);

  // Knowledge base: add a document, the assistant's search finds it, then delete it.
  await db("delete from public.kb_documents where title = 'Festival loan offers e2e'");
  await page.goto("/admin/knowledge");
  await page.getByLabel("Title").fill("Festival loan offers e2e");
  await page.getByLabel("Text").fill("## Diwali processing fee waiver\n\nDuring the zorblat festival window, processing fees on personal loans are waived for salaried applicants.");
  await page.getByRole("button", { name: "Add to knowledge base" }).click();
  await expect(page.getByText("Added. The assistant can use it now.")).toBeVisible();
  const row = page.getByRole("row", { name: /Festival loan offers e2e/ });
  await expect(row).toBeVisible();
  const [hit] = await db<{ n: number }>("select count(*)::int as n from public.kb_chunks where search @@ to_tsquery('english', 'zorblat')");
  expect(hit?.n).toBe(1);
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("row", { name: /Festival loan offers e2e/ })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Credit scores/i }).getByRole("button", { name: "Delete" })).toHaveCount(0);

  // Models: metrics, fairness audit and drift.
  await page.goto("/admin/models");
  await expect(page.getByRole("heading", { name: "Test-set performance" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fairness audit (approval model)" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Drift \(PSI/ })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "Credit score" })).toBeVisible();

  // Users: promote a customer to loan officer; admins cannot change their own role.
  const staffId = await createConfirmedUser("admin-promoted.e2e@example.test", { fullName: "Promoted Person" });
  await page.goto("/admin/users?q=admin-promoted");
  await page.getByLabel("Role for admin-promoted.e2e@example.test").selectOption("loan_officer");
  await page.getByRole("button", { name: "Save role" }).click();
  await expect.poll(async () => (await db<{ role: string }>("select role from public.profiles where id = $1", [staffId]))[0]?.role).toBe("loan_officer");
  const self = await page.request.patch(`/api/admin/users/${adminId}`, { data: { role: "customer" } });
  expect(self.status()).toBe(409);

  // Audit log: the changes above are recorded and can be filtered.
  await page.goto("/admin/audit?entity=profile");
  await expect(page.getByRole("cell", { name: "profile.role_changed" }).first()).toBeVisible();
  await page.goto("/admin/audit?action=loan_product");
  await expect(page.getByRole("cell", { name: "loan_product.updated" }).first()).toBeVisible();
});

test("admin: choose AI models per feature, backups and the assistant picker", async ({ page }) => {
  await createConfirmedUser(ADMIN, { fullName: "Admin Test", role: "admin" });
  await db("delete from public.app_settings where key = 'ai'");
  await signIn(page, ADMIN, "/login?next=/admin/ai", /\/admin\/ai$/);
  await expect(page.getByRole("heading", { name: "AI models", level: 1 })).toBeVisible();
  // The e2e server runs without an AI key: the page says so but settings can still be saved.
  await expect(page.getByText("No API key")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Default model" })).toHaveAttribute("placeholder", "claude-haiku-5-5");

  // A bad model id is refused.
  await page.getByRole("combobox", { name: "Default model" }).fill("rm -rf /");
  await page.getByRole("button", { name: "Save AI settings" }).click();
  await expect(page.getByText(/Model ids use letters, digits/)).toBeVisible();

  await page.getByRole("combobox", { name: "Default model" }).fill("gpt-6.2-sol");
  await page.getByLabel("Credit report reading and summaries").fill("claude-opus-5-5[1m]");
  await page.getByLabel("Backup model 1").fill("claude-haiku-5-5");
  await page.getByLabel("Assistant model choices").fill("claude-haiku-5-5, gpt-6.2-sol");
  await page.getByRole("button", { name: "Save AI settings" }).click();
  await expect(page.getByText("AI settings saved.")).toBeVisible();

  const [row] = await db<{ value: Record<string, unknown> }>("select value from public.app_settings where key = 'ai'");
  expect(row!.value).toMatchObject({
    defaultModel: "gpt-6.2-sol",
    purposeModels: { reports: "claude-opus-5-5[1m]", assistant: null },
    fallbackModels: ["claude-haiku-5-5"],
    assistantChoices: ["claude-haiku-5-5", "gpt-6.2-sol"],
  });
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Default model" })).toHaveValue("gpt-6.2-sol");
  await expect(page.getByLabel("Credit report reading and summaries")).toHaveValue("claude-opus-5-5[1m]");

  // Testing a model needs the key.
  expect((await page.request.post("/api/admin/ai/test", { data: { model: "gpt-6.2-sol" } })).status()).toBe(503);
  // The change is audited, and only admins may make it.
  await page.goto("/admin/audit?action=settings.ai");
  await expect(page.getByRole("cell", { name: "settings.ai_updated" }).first()).toBeVisible();
  expect((await page.request.get("/api/assistant/models")).ok()).toBe(true);
  await db("delete from public.app_settings where key = 'ai'");
});

test("customers and officers cannot change AI settings", async ({ page }) => {
  await createConfirmedUser(OFFICER, { fullName: "Officer Review", role: "loan_officer" });
  await signIn(page, OFFICER, "/login?next=/admin", /\/admin$/);
  await expect(page.getByRole("link", { name: "AI models" })).toHaveCount(0);
  expect((await page.goto("/admin/ai"))!.status()).toBe(404);
  expect((await page.request.patch("/api/admin/ai", { data: { defaultModel: "gpt-6.2-sol" } })).status()).toBe(403);
  expect((await page.request.post("/api/admin/ai/test", { data: { model: "gpt-6.2-sol" } })).status()).toBe(403);
});

test("ADMIN_EMAILS makes the owner's account admin when it signs in", async ({ page }) => {
  const email = "bootstrap-admin.e2e@example.test";
  const id = await createConfirmedUser(email, { fullName: "Owner Bootstrap" });
  await signIn(page, email, "/login?next=/admin", /\/admin$/);
  await expect(page.getByRole("link", { name: "AI models" })).toBeVisible();
  const [row] = await db<{ role: string }>("select role from public.profiles where id = $1", [id]);
  expect(row?.role).toBe("admin");
  const audit = await db<{ diff: { via?: string } }>("select diff from public.audit_logs where entity_id = $1 and action = 'profile.role_changed'", [id]);
  expect(audit.some((a) => a.diff.via === "ADMIN_EMAILS")).toBe(true);

  // Already signed in when the setting was added: opening /admin is enough.
  await db("update public.profiles set role = 'customer' where id = $1", [id]);
  await page.goto("/dashboard");
  await page.getByRole("banner").getByRole("link", { name: "Admin", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  expect((await db<{ role: string }>("select role from public.profiles where id = $1", [id]))[0]?.role).toBe("admin");
});

test("the header links staff to the admin area, and customers do not see it", async ({ page, browser }) => {
  await createConfirmedUser(OFFICER, { fullName: "Officer Review", role: "loan_officer" });
  await signIn(page, OFFICER, "/login?next=/dashboard", /\/dashboard$/);
  await page.getByRole("banner").getByRole("link", { name: "Admin", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const ctx = await browser.newContext();
  const customer = await ctx.newPage();
  await createConfirmedUser(CUSTOMER, { fullName: "Plain Customer" });
  await signIn(customer, CUSTOMER, "/login?next=/dashboard", /\/dashboard$/);
  await expect(customer.getByRole("banner").getByRole("link", { name: "My account" })).toBeVisible();
  await expect(customer.getByRole("banner").getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
  await ctx.close();
});

/** A PDF with text that is not in any layout the reader knows. */
async function unknownLayoutPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  ["Consumer Credit Information Report (new layout 2027)", "Member: Asha Rao", "Score band: 760", "Facility list follows on the next page",
    "Facility 1  Housing finance  Outstanding 3,20,000", "Facility 2  Card  Outstanding 12,000", "End of document"].forEach((line, i) =>
    page.drawText(line, { x: 50, y: 780 - i * 22, size: 12, font }),
  );
  return Buffer.from(await doc.save());
}

test("a report the reader cannot handle goes to an officer, who enters the figures and accepts it", async ({ page, browser }) => {
  await signInAsCustomer(page, CUSTOMER);
  await page.goto("/credit-report/upload");
  await page.getByLabel("Credit report file").setInputFiles({ name: "new-layout.pdf", mimeType: "application/pdf", buffer: await unknownLayoutPdf() });
  await page.getByRole("button", { name: "Upload and analyse" }).click();
  await expect(page).toHaveURL(/\/credit-report\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await expect(page.getByText("A LoanScope officer is reviewing this report")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/could not read this report automatically/).first()).toBeVisible();
  const reportId = page.url().split("/").pop()!;
  expect((await db<{ n: number }>("select count(*)::int as n from public.report_files where report_id = $1", [reportId]))[0]?.n).toBe(1);

  await createConfirmedUser(OFFICER, { fullName: "Officer Review", role: "loan_officer" });
  const ctx = await browser.newContext();
  const officer = await ctx.newPage();
  await signIn(officer, OFFICER, "/login?next=/admin/reports", /\/admin\/reports$/);
  await officer.goto("/admin/reports?show=all&q=" + encodeURIComponent(CUSTOMER));
  await expect(officer.getByRole("cell", { name: /In review/ }).first()).toBeVisible();
  await officer.goto(`/admin/reports/${reportId}`);
  await expect(officer.getByRole("group", { name: "Key figures from the PDF" })).toBeVisible();

  // Accepting without the figures is refused.
  const bare = await officer.request.post(`/api/admin/reports/${reportId}/review`, { data: { action: "accept", report_date: new Date().toISOString().slice(0, 10), notes: "Checked the PDF." } });
  expect(bare.status()).toBe(400);
  expect((await bare.json()).error).toMatch(/enter its key figures/);

  await officer.getByLabel("Credit score").fill("760");
  await officer.getByLabel("Report date").fill(new Date().toISOString().slice(0, 10));
  await officer.getByLabel("Bureau").selectOption("cibil");
  const figures: [string, string][] = [
    ["Total accounts", "2"], ["Active (open) accounts", "2"], ["Secured accounts", "1"], ["Total outstanding (₹)", "332000"],
    ["Total monthly EMI (₹)", "9500"], ["Total overdue (₹)", "0"], ["Highest days past due, last 12 months", "0"],
    ["Highest days past due, last 24 months", "0"], ["Months 30+ days late, last 24 months", "0"], ["Written-off accounts", "0"],
    ["Settled accounts", "0"], ["Enquiries, last 6 months", "1"], ["Enquiries, last 12 months", "2"], ["Age of oldest account (months)", "60"],
  ];
  for (const [label, value] of figures) await officer.getByLabel(label, { exact: true }).fill(value);
  // An impossible combination is caught first.
  await officer.getByLabel("Active (open) accounts", { exact: true }).fill("5");
  await officer.getByLabel("Review notes").fill("New CIBIL layout; figures copied from the PDF.");
  await officer.getByRole("button", { name: "Accept report" }).click();
  await expect(officer.getByText("Active accounts cannot exceed total accounts.")).toBeVisible();
  await officer.getByLabel("Active (open) accounts", { exact: true }).fill("2");
  await officer.getByRole("button", { name: "Accept report" }).click();
  await expect(officer.getByText(/Reviewed: Analysed/)).toBeVisible();
  await ctx.close();

  const [data] = await db<{ derived_features: Record<string, unknown>; parser_version: string }>("select derived_features, parser_version from public.credit_report_data where report_id = $1", [reportId]);
  expect(data).toMatchObject({ parser_version: "manual", derived_features: { credit_score: 760, active_accounts: 2, total_existing_emi: 9500, enquiries_6m: 1, thin_file: false } });
  await page.reload();
  await expect(page.getByLabel(/Credit score 760 out of 900/)).toBeVisible();
});

test("an officer can read again a report that got stuck while being read", async ({ page, browser }) => {
  await signInAsCustomer(page, CUSTOMER);
  await uploadReport(page, "cibil-prime.pdf");
  const reportId = page.url().split("/").pop()!;
  // Simulate a reading that was interrupted 10 minutes ago.
  await db(`begin; set local session_replication_role = replica;
    update public.credit_reports set status = 'processing', updated_at = now() - interval '10 minutes' where id = '${reportId}';
    commit;`);
  await createConfirmedUser(OFFICER, { fullName: "Officer Review", role: "loan_officer" });
  const ctx = await browser.newContext();
  const officer = await ctx.newPage();
  await signIn(officer, OFFICER, "/login?next=/admin/reports", /\/admin\/reports$/);
  await expect(officer.getByRole("cell", { name: /Being read/ }).first()).toBeVisible();
  await officer.goto(`/admin/reports/${reportId}`);
  await expect(officer.getByText("Reading was interrupted")).toBeVisible();
  await officer.getByRole("button", { name: "Read again" }).click();
  await expect(officer.getByText("Reading started. Refresh in a minute.")).toBeVisible();
  await expect.poll(async () => (await db<{ status: string }>("select status from public.credit_reports where id = $1", [reportId]))[0]?.status, { timeout: 30_000 }).toBe("analysed");
  await ctx.close();
});
