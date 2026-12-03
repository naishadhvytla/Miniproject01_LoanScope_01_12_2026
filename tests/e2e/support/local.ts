/**
 * Helpers for e2e tests against the LOCAL stack only (docker-compose.dev.yml):
 * Postgres on 54322, GoTrue (stand-in for Voroa Auth) on 9999, Mailpit on 54324.
 * They refuse to run against anything that is not local.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Page } from "@playwright/test";
import pg from "pg";

function env(name: string): string {
  if (process.env[name]) return process.env[name]!;
  const file = readFileSync(resolve(process.cwd(), ".env.local"), "utf8");
  const m = file.match(new RegExp(`^${name}=(.*)$`, "m"));
  if (!m) throw new Error(`${name} missing from .env.local`);
  return m[1]!.trim();
}

const DATABASE_URL = env("DATABASE_URL");
const AUTH_URL = env("AUTH_URL");
const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? "http://localhost:54324";
if (!/localhost|127\.0\.0\.1/.test(DATABASE_URL) || !/localhost|127\.0\.0\.1/.test(AUTH_URL)) {
  throw new Error("e2e helpers only run against the local stack");
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 3 });
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));

/** Run SQL against the local database (test setup and assertions only). */
export async function db<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(text, params as never[])).rows as T[];
}

export const PASSWORD = "Test-password-123";

export const TEST_EMAILS = {
  account: "account.e2e@example.test",
  other: "other.e2e@example.test",
  reports: "reports.e2e@example.test",
  mobile: "mobile.e2e@example.test",
} as const;

/** Remove a user (login, profile and everything that cascades from it). */
export async function deleteUsersMatching({ email }: { email: string }) {
  await db("delete from public.profiles where email = lower($1)", [email]);
  await db("delete from auth.users where email = lower($1)", [email]);
}

/** Create a login with a confirmed email (as if the confirmation link was opened). */
export async function createConfirmedUser(email: string, opts: { fullName?: string; role?: "customer" | "loan_officer" | "admin" } = {}): Promise<string> {
  await deleteUsersMatching({ email });
  const res = await fetch(`${AUTH_URL}/signup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, data: opts.fullName ? { full_name: opts.fullName } : {} }),
  });
  const user = (await res.json()) as { id?: string; msg?: string };
  if (!res.ok || !user.id) throw new Error(`Test signup for ${email} failed: ${res.status} ${JSON.stringify(user)}`);
  await db("update auth.users set email_confirmed_at = now() where id = $1", [user.id]);
  await db("insert into public.profiles (id, email, full_name, role) values ($1, lower($2), $3, $4)", [user.id, email, opts.fullName ?? null, opts.role ?? "customer"]);
  return user.id;
}

/** Sign in through the real login page with email and password. */
export async function signIn(page: Page, email: string, start = "/login?next=/profile", expectUrl: RegExp = /\/profile$/) {
  await page.goto(start);
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  // The start URL may itself end in the destination (…?next=/profile), so wait to leave /login first.
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
  await expect(page).toHaveURL(expectUrl);
}

export async function profileByEmail(email: string) {
  const [row] = await db("select * from public.profiles where email = lower($1)", [email]);
  return (row as (Record<string, unknown> & { id: string }) | undefined) ?? null;
}

export async function clearMailboxFor(to: string) {
  await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`, { method: "DELETE" });
}

/** Wait for an email to `to` and return its first link to the auth server's /verify. */
export async function latestAuthLink(to: string, timeoutMs = 15_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const body = (await res.json()) as { messages?: { ID: string }[] };
    const id = body.messages?.[0]?.ID;
    if (id) {
      const msg = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${id}`)).json()) as { HTML?: string; Text?: string };
      const match = `${msg.HTML ?? ""} ${msg.Text ?? ""}`.match(/https?:\/\/[^\s"'<>]+\/verify\?[^\s"'<>]+/);
      if (match) return match[0].replaceAll("&amp;", "&");
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`No auth email for ${to}`);
}
