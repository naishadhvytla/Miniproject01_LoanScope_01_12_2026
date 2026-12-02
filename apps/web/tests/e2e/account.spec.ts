import { expect, test, type Page } from "@playwright/test";
import {
  admin,
  clearMailbox,
  deleteUsersMatching,
  latestAuthLink,
  magicLinkPath,
  profileByPhone,
  TEST_OTP,
  TEST_PHONES,
} from "./support/local-supabase";

// Milestone 2 acceptance: sign in both ways, link phone / email, complete the profile.
// Auth flows run once (desktop); they share local test phone numbers, so serial.
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "account flows run on desktop only");
});

async function signInWithPhone(page: Page, phone: string, next = "/profile") {
  await page.goto(next);
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("Verification code").fill(TEST_OTP);
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`${next}$`));
}

test("phone user signs up, completes the profile and adds an email", async ({ page }) => {
  test.setTimeout(90_000);
  const email = "phone.user@example.test";
  await deleteUsersMatching({ phone: TEST_PHONES.signup, email });
  await clearMailbox();

  await signInWithPhone(page, TEST_PHONES.signup);
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByText("Verified").first()).toBeVisible();

  // Personal details
  await page.getByLabel("Full name").fill("Asha Rao");
  await page.getByLabel("Date of birth").fill("1994-05-10");
  await page.getByLabel("Address", { exact: true }).fill("12 MG Road");
  await page.getByLabel("City").fill("Guntur");
  await page.getByLabel("State or union territory").selectOption("Andhra Pradesh");
  await page.getByLabel("PIN code").fill("522001");
  await page.getByRole("button", { name: "Save personal details" }).click();
  await expect(page.getByText("Personal details saved.")).toBeVisible();

  // PAN: stored masked + hashed only
  await page.getByLabel("PAN", { exact: true }).fill("abcde1234f");
  await page.getByRole("button", { name: "Save PAN" }).click();
  await expect(page.getByText("PAN saved. Only a masked copy is kept.")).toBeVisible();
  const afterPan = await profileByPhone(TEST_PHONES.signup);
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

  // Only the email is missing now
  await page.reload();
  await expect(page.getByText("1 detail left before eligibility can be checked")).toBeVisible();
  await expect(page.getByRole("link", { name: "Email address" })).toBeVisible();

  // Add email through the confirmation link
  await page.getByLabel("Add an email address").fill(email);
  await page.getByRole("button", { name: "Send confirmation link" }).click();
  await expect(page.getByText("Confirmation sent")).toBeVisible();
  const link = await latestAuthLink(email);
  await page.goto(link);
  await expect(page).toHaveURL(/\/profile/);
  await expect(page.getByText("Your profile is complete. Next, upload a credit report.")).toBeVisible();

  const done = await profileByPhone(TEST_PHONES.signup);
  expect(done?.email).toBe(email);
  expect(done?.completeness).toBe(100);
});

test("an email (Google-style) user verifies a mobile number", async ({ page }) => {
  const email = "google.style@example.test";
  await deleteUsersMatching({ phone: TEST_PHONES.link, email });
  const { error } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: "Ravi Kumar" } });
  expect(error).toBeNull();

  await page.goto(await magicLinkPath(email, "/profile"));
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByText("Verify your mobile number").first()).toBeVisible();

  await page.getByRole("button", { name: "Verify mobile number" }).click();
  await page.getByLabel("Your mobile number").fill(TEST_PHONES.link);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("Verification code").fill(TEST_OTP);
  await page.getByRole("button", { name: "Verify number" }).click();
  await expect(page.getByText("+91 99999 •••02")).toBeVisible();

  const profile = await profileByPhone(TEST_PHONES.link);
  expect(profile?.phone_verified).toBe(true);
  expect(profile?.full_name).toBe("Ravi Kumar");
});

test("consents can be given and withdrawn, with a warning for report storage", async ({ page }) => {
  await deleteUsersMatching({ phone: TEST_PHONES.other });
  await signInWithPhone(page, TEST_PHONES.other);

  await page.getByRole("button", { name: "Give consent: Store my credit reports" }).click();
  await expect(page.getByText("Consent recorded.")).toBeVisible();
  await page.getByRole("button", { name: "Withdraw: Store my credit reports" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("deletes every credit report");
  await page.getByRole("button", { name: "Withdraw and delete reports" }).click();
  await expect(page.getByText("Consent withdrawn. 0 stored reports were deleted.")).toBeVisible();

  const profile = await profileByPhone(TEST_PHONES.other);
  const { data: rows } = await admin.from("consents").select("granted").eq("user_id", profile!.id).order("created_at");
  expect(rows?.map((r) => r.granted)).toEqual([true, false]);
});

test("sign out of all devices ends the session", async ({ page }) => {
  await deleteUsersMatching({ phone: TEST_PHONES.other });
  await signInWithPhone(page, TEST_PHONES.other);
  await expect(page.getByText("This device")).toBeVisible();
  await page.getByRole("button", { name: "Sign out of all devices" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/login\?next=%2Fprofile/);
});

test("deleting the account removes the user and anonymises the audit trail", async ({ page }) => {
  await deleteUsersMatching({ phone: TEST_PHONES.other });
  await signInWithPhone(page, TEST_PHONES.other);
  const profile = await profileByPhone(TEST_PHONES.other);
  const userId = profile!.id;

  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.getByLabel('Type "DELETE" to confirm').fill("DELETE");
  await page.getByRole("button", { name: "Delete my account permanently" }).click();
  await expect(page).toHaveURL(/\/\?account=deleted$/);

  expect(await profileByPhone(TEST_PHONES.other)).toBeNull();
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
  await deleteUsersMatching({ phone: TEST_PHONES.other });
  await page.goto("/login?next=https://evil.example/steal");
  await page.getByLabel("Mobile number").fill(TEST_PHONES.other);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("Verification code").fill(TEST_OTP);
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page).toHaveURL(/localhost:3000\/profile$/);
});
