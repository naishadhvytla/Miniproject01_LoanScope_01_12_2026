import { expect, test } from "@playwright/test";
import { clearMailboxFor, createConfirmedUser, db, deleteUsersMatching, latestAuthLink, PASSWORD, profileByEmail, signIn, TEST_EMAILS } from "./support/local";

// Accounts on Voroa Auth: sign up with email + password, confirm by email,
// complete the profile, manage consents, sessions and deletion.
// Auth flows run once (desktop); they share test email addresses, so serial.
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "account flows run on desktop only");
});

test("a new user signs up, confirms the email and completes the profile", async ({ page }) => {
  test.setTimeout(90_000);
  const email = TEST_EMAILS.account;
  await deleteUsersMatching({ email });
  await clearMailboxFor(email);
  // The sample PAN used below must not belong to another test user.
  await db("update public.profiles set pan_hash = null, pan_masked = null where pan_masked = 'XXXXX1234F'");

  // The new user arrives through another user's referral link.
  const referrerId = await createConfirmedUser(TEST_EMAILS.other);
  const [referrer] = await db<{ referral_code: string }>("select referral_code from public.profiles where id = $1", [referrerId]);
  await page.goto(`/r/${referrer!.referral_code}`);
  await expect(page).toHaveURL(/\/signup$/);
  await page.getByLabel("Full name").fill("Asha Rao");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();

  // Signing in before confirming is refused with a clear message.
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(/Please confirm your email first/)).toBeVisible();

  // The confirmation link signs the user in.
  await page.goto(await latestAuthLink(email));
  await expect(page).toHaveURL(/\/profile$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByText(email).first()).toBeVisible();
  expect((await profileByEmail(email))?.referred_by).toBe(referrerId);
  await expect(page.getByRole("heading", { name: "Invite friends" })).toBeVisible();
  await expect(page.getByLabel("Your invite link")).toHaveValue(/\/r\/[0-9a-f]{8}$/);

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

test("a wrong password is refused", async ({ page }) => {
  await createConfirmedUser(TEST_EMAILS.other);
  await page.goto("/login");
  await page.getByLabel("Email address").fill(TEST_EMAILS.other);
  await page.getByLabel("Password").fill("Not-the-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That email and password don't match.")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("a forgotten password can be reset by email, which signs out other devices", async ({ page, browser }) => {
  const email = TEST_EMAILS.other;
  await createConfirmedUser(email);
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signIn(otherPage, email);

  await clearMailboxFor(email);
  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a reset link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  await page.goto(await latestAuthLink(email));
  await expect(page.getByLabel("New password")).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("New password").fill("Brand-new-password-9");
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // The other device was signed out.
  await otherPage.goto("/profile");
  await expect(otherPage).toHaveURL(/\/login/);
  await other.close();
});

test("consents can be given and withdrawn, with a warning for report storage", async ({ page }) => {
  const userId = await createConfirmedUser(TEST_EMAILS.other);
  await signIn(page, TEST_EMAILS.other);

  await page.getByRole("button", { name: "Give consent: Store my credit reports" }).click();
  await expect(page.getByText("Consent recorded.")).toBeVisible();
  await page.getByRole("button", { name: "Withdraw: Store my credit reports" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("deletes every credit report");
  await page.getByRole("button", { name: "Withdraw and delete reports" }).click();
  await expect(page.getByText("Consent withdrawn. 0 stored reports were deleted.")).toBeVisible();

  const rows = await db<{ granted: boolean }>("select granted from public.consents where user_id = $1 order by created_at", [userId]);
  expect(rows.map((r) => r.granted)).toEqual([true, false]);
});

test("sign out of all devices ends the session", async ({ page }) => {
  await createConfirmedUser(TEST_EMAILS.other);
  await signIn(page, TEST_EMAILS.other);
  await expect(page.getByText("This device")).toBeVisible();
  await page.getByRole("button", { name: "Sign out of all devices" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/login\?next=%2Fprofile/);
});

test("deleting the account removes the user and anonymises the audit trail", async ({ page }) => {
  const userId = await createConfirmedUser(TEST_EMAILS.other);
  await signIn(page, TEST_EMAILS.other);

  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.getByLabel('Type "DELETE" to confirm').fill("DELETE");
  await page.getByRole("button", { name: "Delete my account permanently" }).click();
  await expect(page).toHaveURL(/\/\?account=deleted$/);

  expect(await profileByEmail(TEST_EMAILS.other)).toBeNull();
  expect(await db("select id from auth.users where id = $1", [userId])).toEqual([]);
  expect(await db("select id from public.audit_logs where entity_id = $1", [userId])).toEqual([]);
  const deletion = await db<{ actor_id: string | null }>("select actor_id from public.audit_logs where action = 'account.deleted' order by created_at desc limit 1");
  expect(deletion[0]?.actor_id).toBeNull();
});

test("protected pages redirect signed-out visitors and keep the destination", async ({ page }) => {
  await page.goto("/credit-report/upload?product=gold-loan");
  await expect(page).toHaveURL("/login?next=%2Fcredit-report%2Fupload%3Fproduct%3Dgold-loan");
});

test("login ignores off-site next parameters", async ({ page }) => {
  await createConfirmedUser(TEST_EMAILS.other);
  await signIn(page, TEST_EMAILS.other, "/login?next=https://evil.example/steal", /localhost:3000\/dashboard$/);
});
