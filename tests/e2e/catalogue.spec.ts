import { expect, test } from "@playwright/test";

// Milestone 1 acceptance: every catalogue link renders a product page from the DB.
test.describe("loan catalogue", () => {
  test.describe.configure({ mode: "serial" });

  test("every category and product link renders its page", async ({ page, request }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "crawl once");
    test.setTimeout(120_000);

    await page.goto("/");
    const categoryHrefs = await page
      .locator('footer nav[aria-label="Loans"] a')
      .evaluateAll((links) => links.map((a) => a.getAttribute("href")!));
    expect(categoryHrefs).toEqual([
      "/loans/personal-loan",
      "/loans/business-loan",
      "/loans/home-loan",
      "/loans/other-loans",
    ]);

    const productHrefs: string[] = [];
    for (const href of categoryHrefs) {
      await page.goto(href);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const links = await page
        .locator(`main a[href^="${href}/"]`)
        .evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
      productHrefs.push(...new Set(links));
    }
    expect(new Set(productHrefs).size).toBe(70);

    // Each product page: 200, an h1, and either key facts (products) or a parent link (guides).
    for (const href of productHrefs) {
      const response = await request.get(href);
      expect(response.status(), href).toBe(200);
      const html = await response.text();
      expect(html, href).toMatch(/<h1[^>]*>[^<]+<\/h1>/);
      // Guides link to their parent product ("See <name>"; React may split the text with a comment).
      expect(html, href).toMatch(/Key facts|See (?:<!-- -->)?[A-Z]/);
    }
  });

  test("a product page shows rules from the database", async ({ page }) => {
    await page.goto("/loans/personal-loan/personal-loan");
    await expect(page.getByRole("heading", { level: 1, name: "Personal Loan" })).toBeVisible();
    await expect(page.getByText("Credit score of 700 or above")).toBeVisible();
    await expect(page.getByText("₹50,000 to ₹40 Lakh", { exact: true })).toBeVisible();
  });

  test("a product under the wrong category is a 404", async ({ request }) => {
    const response = await request.get("/loans/home-loan/gold-loan");
    expect(response.status()).toBe(404);
  });
});

test.describe("navigation", () => {
  test("desktop mega-menu opens, switches category and closes with Escape", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "desktop only");
    await page.goto("/");
    const trigger = page.getByRole("button", { name: "Loans", exact: true });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("link", { name: "Home Loan", exact: true }).first().focus();
    await expect(page.getByRole("link", { name: "Plot Loan" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toBeFocused();
  });

  test("mobile drawer lists categories in an accordion", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "mobile only");
    await page.goto("/");
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("button", { name: "Business Loan" }).click();
    await page.getByRole("link", { name: "Mudra Loan" }).click();
    await expect(page).toHaveURL(/\/loans\/business-loan\/mudra-loan$/);
    await expect(page.getByRole("heading", { level: 1, name: "Mudra Loan" })).toBeVisible();
  });

  test("no horizontal scrolling on a phone", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "mobile only");
    for (const path of ["/", "/loans/home-loan", "/loans/home-loan/home-loan"]) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });
});
