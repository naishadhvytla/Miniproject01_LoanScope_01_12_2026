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
import { admin, deleteUsersMatching, profileByPhone, TEST_OTP } from "./local-supabase";

const ML_DIR = resolve(process.cwd(), "../../ml-service");
let samplesDir: string | null = null;

/** Generate the synthetic samples once per test run, dated today. */
export function samplePath(name: string): string {
  if (!samplesDir) {
    samplesDir = mkdtempSync(join(tmpdir(), "loanscope-samples-"));
    execFileSync(join(ML_DIR, ".venv/bin/python"), ["-m", "samples.generate", "--out", samplesDir], { cwd: ML_DIR, stdio: "ignore" });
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

/** Sign in with a test phone and give the profile the persona's details. */
export async function signInAsCustomer(page: Page, phone: string, persona = ASHA, { consents = true } = {}) {
  await deleteUsersMatching({ phone });
  await page.goto("/login?next=/profile");
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("Verification code").fill(TEST_OTP);
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page).toHaveURL(/\/profile$/);

  const profile = await profileByPhone(phone);
  const pepper = localPepper();
  await admin
    .from("profiles")
    .update({
      full_name: persona.full_name,
      dob: persona.dob,
      pan_masked: `XXXXX${persona.pan.slice(5)}`,
      pan_hash: createHmac("sha256", pepper).update(persona.pan).digest("hex"),
    })
    .eq("id", profile!.id);
  if (consents) {
    const now = new Date().toISOString();
    await admin.from("consents").insert(
      ["data_processing", "ai_processing", "report_storage"].map((type) => ({ user_id: profile!.id, type, granted: true, granted_at: now, version: "test" })),
    );
  }
  return profile!.id;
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
}
