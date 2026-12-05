/**
 * Helpers for report e2e tests: fresh synthetic sample PDFs (dated today, so
 * they are never "expired") and a fully set-up test customer.
 */
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, type Page } from "@playwright/test";
import { createConfirmedUser, db, signIn } from "./local";

const TRAINING_DIR = resolve(process.cwd(), "training");
let samplesDir: string | null = null;

/** Generate the synthetic samples once per test run, dated today (needs training/.venv). */
export function samplePath(name: string): string {
  if (!samplesDir) {
    samplesDir = mkdtempSync(join(tmpdir(), "loanscope-samples-"));
    execFileSync(join(TRAINING_DIR, ".venv/bin/python"), ["-m", "samples.generate", "--out", samplesDir], { cwd: TRAINING_DIR, stdio: "ignore" });
  }
  return join(samplesDir, name);
}

function localPepper(): string {
  const env = readFileSync(resolve(process.cwd(), ".env.local"), "utf8");
  const match = env.match(/^PAN_HASH_PEPPER=(.+)$/m);
  if (!match) throw new Error("PAN_HASH_PEPPER missing from .env.local");
  return match[1]!.trim();
}

/** The "prime" sample persona: ASHA RAO, born 10 May 1994, PAN ABCDE1234F. */
export const ASHA = { full_name: "Asha Rao", dob: "1994-05-10", pan: "ABCDE1234F" };

/** Create a confirmed customer with the persona's details, sign in, return the user id. */
export async function signInAsCustomer(page: Page, email: string, persona = ASHA, { consents = true } = {}) {
  const userId = await createConfirmedUser(email, { fullName: persona.full_name });
  const panHash = createHmac("sha256", localPepper()).update(persona.pan).digest("hex");
  // One PAN belongs to one account: take the sample persona's PAN off earlier test users.
  await db("update public.profiles set pan_hash = null, pan_masked = null where pan_hash = $1 and id <> $2", [panHash, userId]);
  await db("update public.profiles set full_name = $2, dob = $3, pan_masked = $4, pan_hash = $5 where id = $1", [
    userId,
    persona.full_name,
    persona.dob,
    `XXXXX${persona.pan.slice(5)}`,
    panHash,
  ]);
  if (consents) {
    for (const type of ["data_processing", "ai_processing", "report_storage"]) {
      await db("insert into public.consents (user_id, type, granted, granted_at, version) values ($1, $2, true, now(), 'test')", [userId, type]);
    }
  }
  await signIn(page, email);
  return userId;
}

export async function uploadReport(page: Page, file: string, password?: string) {
  await page.goto("/credit-report/upload");
  await page.getByLabel("Credit report file").setInputFiles(samplePath(file));
  if (password) {
    await page.getByLabel("This PDF has a password").check();
    await page.getByLabel("PDF password").fill(password);
  }
  await page.getByRole("button", { name: "Upload and analyse" }).click();
  await expect(page).toHaveURL(/\/credit-report\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  // The report is read in the background; the page refreshes until it is done.
  await expect(page.getByText("Reading your report…")).toHaveCount(0, { timeout: 60_000 });
}

/** Fill the rest of the profile so it is 100% complete (needed for eligibility). */
export async function completeProfile(userId: string, overrides: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = {
    phone: "+919876543210",
    address_line1: "12 MG Road",
    city: "Guntur",
    state: "Andhra Pradesh",
    pincode: "522001",
    employment_type: "salaried",
    employer_name: "Acme Technologies",
    years_in_current_job: 4,
    monthly_income: 120000,
    monthly_expenses: 35000,
    dependants: 1,
    residence_type: "rented",
    ...overrides,
  };
  const keys = Object.keys(values);
  await db(`update public.profiles set ${keys.map((k, i) => `"${k}" = $${i + 2}`).join(", ")} where id = $1`, [userId, ...keys.map((k) => values[k])]);
}
