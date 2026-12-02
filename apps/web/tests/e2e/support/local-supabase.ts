/**
 * Helpers for e2e tests against the LOCAL Supabase stack only. Keys are read
 * at run time from `supabase status` (or E2E_* env vars), never written into
 * the repository, and the helpers refuse to run against any non-local URL.
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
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

/** Test phone numbers configured with fixed codes in supabase/config.jsonc. */
export const TEST_PHONES = { signup: "9999900001", link: "9999900002", other: "9999900003" } as const;
export const TEST_OTP = "123456";

/** Delete any user holding this phone or email so each test starts clean. */
export async function deleteUsersMatching({ phone, email }: { phone?: string; email?: string }) {
  for (let page = 1; page < 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    for (const u of data.users) {
      const phoneMatch = phone && u.phone === `91${phone}`;
      const emailMatch = email && u.email === email;
      if (phoneMatch || emailMatch) await admin.auth.admin.deleteUser(u.id);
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

/** Wait for an email to arrive in Mailpit and return the first auth link in it. */
export async function latestAuthLink(to: string, timeoutMs = 15_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const body = (await res.json()) as { messages?: { ID: string }[] };
    const id = body.messages?.[0]?.ID;
    if (id) {
      const msg = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${id}`)).json()) as { HTML?: string; Text?: string };
      const content = `${msg.HTML ?? ""} ${msg.Text ?? ""}`;
      const match = content.match(/https?:\/\/[^\s"'<>]+\/auth\/v1\/verify[^\s"'<>]+/);
      if (match) return match[0].replaceAll("&amp;", "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No auth email for ${to}`);
}

export async function clearMailbox() {
  await fetch(`${MAILPIT_URL}/api/v1/messages`, { method: "DELETE" });
}

export async function profileByPhone(phone: string) {
  const { data } = await admin.from("profiles").select("*").eq("phone", `91${phone}`).maybeSingle();
  return data;
}
