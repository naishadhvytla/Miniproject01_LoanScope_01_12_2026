import { expect, test } from "@playwright/test";
import {
  admin,
  deleteUsersMatching,
  magicLinkPath,
  profileByEmail,
  signInWithEmailCode,
  TEST_EMAILS,
} from "./support/local-supabase";

// Milestone 2 acceptance: sign in with an email code, complete the profile, manage the account.
// Auth flows run once (desktop); they share test email addresses, so serial.
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "account flows run on desktop only");
});

test("a new user signs up with an email code and completes the profile", async ({ page }) => {
  test.setTimeout(90_000);
  const email = TEST_EMAILS.account;
  await deleteUsersMatching({ email });

  await signInWithEmailCode(page, email);
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByText(email).first()).toBeVisible();
  await expect(page.getByText("Verified").first()).toBeVisible();

  // Personal details, including a mobile number (contact only, no SMS)
  await page.getByLabel("Full name").fill("Asha Rao");
  await page.getByLabel("Date of birth").fill("1994-05-10");
  await page.getByLabel("Mobile number").fill("12345");
  await page.getByLabel("Address", { exact: true }).fill("12 MG Road");
  await page.getByLabel("City").fill("Guntur");
  await page.getByLabel("State or union territory").selectOption("Andhra Pradesh");
  await page.getByLabel("PIN code").fill("522001");
  await page.getByRole("button", { name: "Save personal details" }).click();
  await expect(page.getByText("Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9.")).toBeVisible();
  await page.getByLabel("Mobile number").fill("98765 43210");
  await page.getByRole("button", { name: "Save personal details" }).click();
  await expect(page.getByText("Personal details saved.")).toBeVisible();
  // PAN: stored masked + hashed only
  await page.getByLabel("PAN", { exact: true }).fill("abcde1234f");
  await page.getByRole("button", { name: "Save PAN" }).click();
  await expect(page.getByText("PAN saved. Only a masked copy is kept.")).toBeVisible();
  const afterPan = await profileByEmail(email);
  expect(afterPan?.pan_masked).toBe("XXXXX1234F");
  expect(afterPan?.pan_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(afterPan)).not.toContain("ABCDE1234F");

  // Employment: employer fields appear for salaried people and are required
  await page.getByLabel("Employment type").selectOption("salaried");
  await page.getByRole("button", { name: "Save employment" }).click();
  await expect(page.getByText("Enter your employer or business name")).toBeVisible();
  await page.getByLabel("Employer name").fill("Acme Technologies");
  await page.getByLabel("Years in current job").fill("3");
  await page.getByRole("button", { name: "Save employment" }).click();
  await expect(page.getByText("Employment details saved.")).toBeVisible();

  // Financials
  await page.getByLabel("Monthly take-home income").fill("80000");
  await page.getByLabel("Monthly household expenses").fill("25000");
  await page.getByLabel("EMIs you pay now").fill("8000");
  await page.getByLabel("Dependants").fill("1");
  await page.getByLabel("Where you live").selectOption("rented");
  await expect(page.getByText("Your EMIs take 10% of your income today.")).toBeVisible();
  await page.getByRole("button", { name: "Save financials" }).click();
  await expect(page.getByText("Financial details saved.")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Your profile is complete. Next, upload a credit report.")).toBeVisible();

  const done = await profileByEmail(email);
  expect(done?.phone).toBe("+919876543210");
  expect(done?.completeness).toBe(100);
});

test("a Google-style user is signed in with a verified email and can link Google", async ({ page }) => {
  const email = "google.style@example.test";
  await deleteUsersMatching({ email });
  const { error } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: "Ravi Kumar" } });
  expect(error).toBeNull();

  await page.goto(await magicLinkPath(email, "/profile"));
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByText(email).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Link Google" })).toBeVisible();
  await expect(page.getByText(/verify your mobile/i)).toHaveCount(0);

  const profile = await profileByEmail(email);
  expect(profile?.full_name).toBe("Ravi Kumar");
});

test("the login page offers Google and email only (no phone sign-in)", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByRole("button", { name: /google/i })).toBeVisible();
  await expect(page.getByLabel(/mobile/i)).toHaveCount(0);
});

test("a wrong email code is rejected", async ({ page }) => {
  const email = TEST_EMAILS.other;
  await deleteUsersMatching({ email });
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Verification code").fill("000000");
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page.getByText("That code is wrong or has expired. Check it, or ask for a new one.")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("consents can be given and withdrawn, with a warning for report storage", async ({ page }) => {
  await deleteUsersMatching({ email: TEST_EMAILS.other });
  await signInWithEmailCode(page, TEST_EMAILS.other);

  await page.getByRole("button", { name: "Give consent: Store my credit reports" }).click();
  await expect(page.getByText("Consent recorded.")).toBeVisible();
  await page.getByRole("button", { name: "Withdraw: Store my credit reports" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("deletes every credit report");
  await page.getByRole("button", { name: "Withdraw and delete reports" }).click();
  await expect(page.getByText("Consent withdrawn. 0 stored reports were deleted.")).toBeVisible();

  const profile = await profileByEmail(TEST_EMAILS.other);
  const { data: rows } = await admin.from("consents").select("granted").eq("user_id", profile!.id).order("created_at");
  expect(rows?.map((r) => r.granted)).toEqual([true, false]);
});

test("sign out of all devices ends the session", async ({ page }) => {
  await deleteUsersMatching({ email: TEST_EMAILS.other });
  await signInWithEmailCode(page, TEST_EMAILS.other);
  await expect(page.getByText("This device")).toBeVisible();
  await page.getByRole("button", { name: "Sign out of all devices" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/login\?next=%2Fprofile/);
});

test("deleting the account removes the user and anonymises the audit trail", async ({ page }) => {
  await deleteUsersMatching({ email: TEST_EMAILS.other });
  await signInWithEmailCode(page, TEST_EMAILS.other);
  const profile = await profileByEmail(TEST_EMAILS.other);
  const userId = profile!.id;

  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.getByLabel('Type "DELETE" to confirm').fill("DELETE");
  await page.getByRole("button", { name: "Delete my account permanently" }).click();
  await expect(page).toHaveURL(/\/\?account=deleted$/);

  expect(await profileByEmail(TEST_EMAILS.other)).toBeNull();
  const { data: auditRows } = await admin.from("audit_logs").select("id").eq("entity_id", userId);
  expect(auditRows).toEqual([]);
  const { data: deletion } = await admin.from("audit_logs").select("actor_id").eq("action", "account.deleted").limit(1);
  expect(deletion?.[0]?.actor_id).toBeNull();
});

test("protected pages redirect signed-out visitors and keep the destination", async ({ page }) => {
  await page.goto("/credit-report/upload?product=gold-loan");
  await expect(page).toHaveURL("/login?next=%2Fcredit-report%2Fupload%3Fproduct%3Dgold-loan");
});

test("login ignores off-site next parameters", async ({ page }) => {
  await deleteUsersMatching({ email: TEST_EMAILS.other });
  await signInWithEmailCode(page, TEST_EMAILS.other, "/login?next=https://evil.example/steal", /localhost:3000\/profile$/);
});
