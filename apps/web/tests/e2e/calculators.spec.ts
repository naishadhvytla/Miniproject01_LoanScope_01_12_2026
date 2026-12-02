import { expect, test } from "@playwright/test";

const slugs = ["emi", "safe-loan", "interest-types", "prepayment", "balance-transfer", "home-affordability", "compare", "tax-benefit"];

test("Milestone 3 acceptance: EMI for ₹10,00,000 at 10.5% for 60 months is ₹21,494", async ({ page }) => {
  await page.goto("/calculators/emi?amount=1000000&rate=10.5&months=60");
  await expect(page.getByText("₹21,494").first()).toBeVisible();
  await expect(page.getByText("₹2,89,634").first()).toBeVisible(); // total interest
});

test("typing in the amount box updates the EMI and the shareable URL", async ({ page }) => {
  await page.goto("/calculators/emi");
  const box = page.getByRole("textbox", { name: "Loan amount" });
  await box.fill("500000");
  await box.press("Enter");
  await expect(page.getByText("₹10,747").first()).toBeVisible(); // 5 L at 10.5% for 5 years
  await expect(page).toHaveURL(/amount=500000/);
});

test("a shared link restores every input, clamped to valid ranges", async ({ page }) => {
  await page.goto("/calculators/emi?amount=999999999999&rate=8&months=120");
  await expect(page.getByRole("textbox", { name: "Loan amount" })).toHaveValue("5,00,00,000");
  await expect(page.getByRole("textbox", { name: "Interest rate (a year)" })).toHaveValue("8");
});

test("Explain this shows a plain-language summary", async ({ page }) => {
  await page.goto("/calculators/emi?amount=1000000&rate=10.5&months=60");
  await page.getByRole("button", { name: "Explain this" }).click();
  await expect(page.getByText("Borrowing ₹10 Lakh at 10.5% a year for 5 years means paying ₹21,494 every month.")).toBeVisible();
});

test("the year rows of the schedule expand into months", async ({ page }) => {
  await page.goto("/calculators/emi?amount=1000000&rate=10.5&months=60");
  await page.getByRole("button", { name: "Year 1" }).click();
  await expect(page.getByRole("rowheader", { name: /^Month 12/ })).toBeVisible();
});

test("prepayment shows the tenure saving", async ({ page }) => {
  await page.goto("/calculators/prepayment?amount=3000000&rate=8.5&months=240&paid=24&lump=200000&charge=0");
  await expect(page.getByText("₹6,22,877")).toBeVisible();
  await expect(page.getByText("₹1,91,158")).toBeVisible();
});

test("loan comparison picks the cheapest offer", async ({ page }) => {
  await page.goto("/calculators/compare");
  await expect(page.getByText("Offer B is cheapest overall.")).toBeVisible();
});

test("all calculators load from the index without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/calculators");
  for (const slug of slugs) {
    await page.goto(`/calculators/${slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Share result" })).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("no calculator scrolls sideways on a phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "mobile only");
  for (const slug of slugs) {
    await page.goto(`/calculators/${slug}`);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, slug).toBeLessThanOrEqual(0);
  }
});
