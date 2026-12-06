import { expect, test } from "@playwright/test";
import { db } from "./support/local";
import { signInAsCustomer } from "./support/reports";

// Milestone 11: security headers, PWA and health check.
test("pages are served with security headers and no CSP violations", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Refused to (load|execute|connect|frame)/i.test(m.text())) violations.push(m.text());
  });
  const res = await page.goto("/");
  const h = res!.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'self'");
  expect(h["content-security-policy"]).toContain("object-src 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("SAMEORIGIN");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["x-powered-by"]).toBeUndefined();
  await page.goto("/calculators/emi");
  await page.goto("/loans/personal-loan");
  await page.getByRole("button", { name: "Ask the LoanScope Assistant" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(violations).toEqual([]);
});

test("installable: manifest, icons, offline page and service worker", async ({ page, request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.short_name).toBe("LoanScope");
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true);
  const sw = await request.get("/sw.js");
  expect(sw.ok()).toBe(true);
  expect(sw.headers()["cache-control"]).toContain("no-store");
  expect(await sw.text()).toContain("Privacy first");

  await page.goto("/");
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? null), { timeout: 15_000 }).toBe("activated");
  await page.reload();
  await page.context().setOffline(true);
  await page.goto("/dashboard").catch(() => {});
  await expect(page.getByRole("heading", { name: "You are offline" })).toBeVisible();

  // Calculators keep working offline once visited (public pages, no personal data).
  await page.context().setOffline(false);
  await page.goto("/calculators/emi");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(500);
  await page.context().setOffline(true);
  await page.goto("/calculators/emi");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/EMI/i);
  await page.getByLabel(/Loan amount/i).first().fill("500000");
  await expect(page.getByText(/₹/).first()).toBeVisible();
  await page.context().setOffline(false);
});

test("health check: liveness and database readiness", async ({ request }) => {
  const live = await request.get("/api/health");
  expect(live.status()).toBe(200);
  expect((await live.json()).status).toBe("ok");
  const ready = await (await request.get("/api/health?deep=1")).json();
  expect(ready.db).toBe("ok");
});

test("push notifications: a device can opt in and out", async ({ page, context, request }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "runs once");
  expect((await request.post("/api/push", { data: {} })).status()).toBe(401);
  const userId = await signInAsCustomer(page, "push.e2e@example.test");
  await db("delete from public.push_subscriptions where user_id = $1", [userId]);
  const keys = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };
  expect((await page.request.post("/api/push", { data: { endpoint: "http://push.example.test/sub", keys } })).status()).toBe(400);
  const endpoint = "https://push.example.test/sub/e2e";
  expect((await page.request.post("/api/push", { data: { endpoint, keys } })).ok()).toBe(true);
  expect((await db("select 1 from public.push_subscriptions where user_id = $1 and endpoint = $2", [userId, endpoint])).length).toBe(1);
  expect((await page.request.delete("/api/push", { data: { endpoint } })).ok()).toBe(true);
  expect((await db("select 1 from public.push_subscriptions where user_id = $1", [userId])).length).toBe(0);

  await context.grantPermissions(["notifications"]);
  await page.goto("/notifications");
  // Headless Chromium reports notification permission as denied, so either state is shown.
  await expect(page.getByText(/Get EMI reminders and decisions on this device|Notifications are blocked for this site/)).toBeVisible();
});

test("the footer's privacy and terms pages exist", async ({ page }) => {
  for (const [path, heading] of [["/privacy", "Privacy and consent"], ["/terms", "Terms of use"]] as const) {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
  }
  await expect(page.getByText("Never stored; used once in memory to open the file")).toHaveCount(0);
  await page.goto("/privacy");
  await expect(page.getByText("Never stored; used once in memory to open the file")).toBeVisible();
});

test("the home page shows the demo video without downloading it until played", async ({ page }) => {
  const videoRequests: string[] = [];
  page.on("request", (r) => r.url().endsWith(".mp4") && videoRequests.push(r.url()));
  await page.goto("/");
  await page.getByRole("link", { name: /Watch the 2½-minute demo/ }).click();
  await expect(page).toHaveURL(/#how-it-works$/);
  const video = page.locator("#how-it-works video");
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute("poster", "/demo/loanscope-demo-poster.jpg");
  await expect(video).toHaveAttribute("preload", "none");
  expect(videoRequests).toEqual([]);
  const head = await page.request.get("/demo/loanscope-demo.mp4", { headers: { range: "bytes=0-99" } });
  expect(head.status()).toBe(206);
  expect(head.headers()["content-type"]).toBe("video/mp4");
});
