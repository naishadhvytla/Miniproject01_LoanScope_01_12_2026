/**
 * Helpers for e2e tests against the LOCAL Supabase stack only. Keys are read
 * at run time from `supabase status` (or E2E_* env vars), never written into
 * the repository, and the helpers refuse to run against any non-local URL.
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

type LocalStatus = { API_URL: string; SECRET_KEY: string; MAILPIT_URL: string };

function localStatus(): LocalStatus {
  if (process.env.E2E_SUPABASE_URL && process.env.E2E_SUPABASE_SECRET_KEY) {
    return {
      API_URL: process.env.E2E_SUPABASE_URL,
      SECRET_KEY: process.env.E2E_SUPABASE_SECRET_KEY,
      MAILPIT_URL: process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324",
    };
  }
  const repoRoot = findRepoRoot(process.cwd());
  const out = execSync("pnpm exec supabase status -o json", { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return JSON.parse(out) as LocalStatus;
}

/** Walk up from the current directory to the folder holding pnpm-workspace.yaml. */
function findRepoRoot(start: string): string {
  let dir = start;
  while (!existsSync(join(dir, "pnpm-workspace.yaml"))) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error("Could not find the repository root");
    dir = parent;
  }
  return dir;
}

const status = localStatus();
export const SUPABASE_URL = status.API_URL;
const MAILPIT_URL = status.MAILPIT_URL;

if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(SUPABASE_URL)) {
  throw new Error("e2e helpers only run against a local Supabase stack");
}

export const admin = createClient(SUPABASE_URL, status.SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** Test email addresses. Local Supabase delivers mail to Mailpit, nothing is sent. */
export const TEST_EMAILS = {
  account: "account.e2e@example.test",
  other: "other.e2e@example.test",
  reports: "reports.e2e@example.test",
  mobile: "mobile.e2e@example.test",
} as const;

/** Delete any user holding this email so each test starts clean. */
export async function deleteUsersMatching({ email }: { email: string }) {
  for (let page = 1; page < 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    for (const u of data.users) {
      if (u.email === email) await admin.auth.admin.deleteUser(u.id);
    }
    if (data.users.length < 200) break;
  }
}

/** A one-time sign-in link for an email user (stands in for Google sign-in). */
export async function magicLinkPath(email: string, next: string) {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  const tokenHash = data.properties.hashed_token;
  return `/auth/callback?token_hash=${tokenHash}&type=magiclink&next=${encodeURIComponent(next)}`;
}

/** Remove earlier emails to this address, so the next code read is the new one. */
export async function clearMailboxFor(to: string) {
  await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`, { method: "DELETE" });
}

/** Wait for the sign-in email in Mailpit and return its 6-digit code. */
export async function latestSignInCode(to: string, timeoutMs = 15_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const body = (await res.json()) as { messages?: { ID: string }[] };
    const id = body.messages?.[0]?.ID;
    if (id) {
      const msg = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${id}`)).json()) as { Text?: string };
      const match = (msg.Text ?? "").match(/\b(\d{6})\b/);
      if (match) return match[1]!;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`No sign-in email for ${to}`);
}

export async function profileByEmail(email: string) {
  const { data } = await admin.from("profiles").select("*").eq("email", email).maybeSingle();
  return data;
}

/**
 * Sign in through the real login page with an email code. Starts on `start`
 * (a protected page or /login?next=...) and waits for `expectUrl`.
 */
export async function signInWithEmailCode(page: Page, email: string, start = "/profile", expectUrl: RegExp = /\/profile$/) {
  await clearMailboxFor(email);
  await page.goto(start);
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByLabel("Verification code")).toBeVisible();
  await page.getByLabel("Verification code").fill(await latestSignInCode(email));
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page).toHaveURL(expectUrl);
}
