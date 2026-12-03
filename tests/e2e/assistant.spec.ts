import { expect, test } from "@playwright/test";
import { createConfirmedUser, db, signIn } from "./support/local";

// Milestone 9: the assistant widget, support handoff and saved history.
// e2e runs with no LLM key, so the model itself is covered by unit tests
// (lib/ai/llm.test.ts) and by manual checks against the gateway.
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "assistant flows run on desktop only");
});

test("the floating assistant opens on any page and says when AI is off", async ({ page }) => {
  await page.goto("/calculators");
  await page.getByRole("button", { name: "Ask the LoanScope Assistant" }).click();
  const dialog = page.getByRole("dialog", { name: "LoanScope Assistant" });
  await expect(dialog.getByRole("button", { name: "Which loan suits me?" })).toBeVisible();
  await dialog.getByLabel("Reply language").selectOption("hi");
  await expect(dialog.getByRole("button", { name: "मेरी रिपोर्ट समझाइए" })).toBeVisible();
  await dialog.getByLabel("Your question").fill("What is FOIR?");
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(dialog.getByText("The assistant is not configured yet.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Calculators hand their result to the assistant.
  await page.goto("/calculators/emi");
  await page.getByRole("button", { name: "Ask the AI about this" }).click();
  await expect(dialog.getByText(/Explain this calculator result/)).toBeVisible();
  await expect(dialog.getByText("The assistant is not configured yet.")).toBeVisible();

  // Not repeated on the full assistant page.
  await page.goto("/assistant");
  await expect(page.getByRole("button", { name: "Ask the LoanScope Assistant" })).toHaveCount(0);
});

test("a signed-in user can ask for a loan officer, which creates a ticket and a notification", async ({ page }) => {
  const email = "helpme.e2e@example.test";
  const userId = await createConfirmedUser(email, { fullName: "Ravi Kumar" });
  await signIn(page, email, "/login?next=/assistant", /\/assistant$/);
  await page.getByRole("button", { name: "Talk to a loan officer" }).click();
  await expect(page.getByText(/A loan officer will reply in your notifications/)).toBeVisible();
  const tickets = await db<{ subject: string; status: string }>("select subject, status from public.support_tickets where user_id = $1", [userId]);
  expect(tickets).toEqual([{ subject: "Help with my loan", status: "open" }]);
  await page.goto("/notifications");
  await expect(page.getByText("A loan officer will contact you")).toBeVisible();
});

test("saved conversations are private to their owner and can be deleted", async ({ page, browser }) => {
  const owner = "history.e2e@example.test";
  const ownerId = await createConfirmedUser(owner);
  const [chat] = await db<{ id: string }>("insert into public.chat_sessions (user_id, title) values ($1, 'EMI question') returning id", [ownerId]);
  await db("insert into public.chat_messages (session_id, user_id, role, content) values ($1, $2, 'user', 'What is an EMI?'), ($1, $2, 'assistant', 'A fixed monthly payment.')", [chat!.id, ownerId]);

  await signIn(page, owner, "/login?next=/assistant", /\/assistant$/);
  await page.getByRole("button", { name: "Past conversations" }).click();
  await page.getByRole("button", { name: "EMI question", exact: true }).click();
  await expect(page.getByText("A fixed monthly payment.")).toBeVisible();

  // Someone else cannot read it.
  await createConfirmedUser("snoop.e2e@example.test");
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signIn(otherPage, "snoop.e2e@example.test");
  expect((await otherPage.request.get(`/api/assistant/sessions/${chat!.id}`)).status()).toBe(404);
  await other.close();

  await page.getByRole("button", { name: "Past conversations" }).click();
  await page.getByRole("button", { name: "Delete all conversation history" }).click();
  await expect.poll(async () => (await db("select id from public.chat_sessions where user_id = $1", [ownerId])).length).toBe(0);
});
