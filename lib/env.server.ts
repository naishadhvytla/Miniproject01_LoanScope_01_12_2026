import "server-only";
import { z } from "zod";

// Server-only settings. Importing this file from a client component fails the
// build ("server-only"), which keeps secrets out of the browser bundle.
const emptyToUndefined = (v: unknown) => (v === "" ? undefined : v);
const serverSchema = z.object({
  /** Voroa Postgres connection string (Connect -> internal URL on Voroa). */
  DATABASE_URL: z.string().min(10),
  /** "off" for local/internal connections, "no-verify" (default) or "verify" for TLS. */
  DATABASE_SSL: z.preprocess(emptyToUndefined, z.enum(["off", "no-verify", "verify"]).optional()),
  /** Voroa Auth URL from the database's Auth tab (no trailing slash). */
  AUTH_URL: z.url().transform((u) => u.replace(/\/+$/, "")),
  /** Optional API key header some Voroa Auth setups require. */
  AUTH_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  APP_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  PAN_HASH_PEPPER: z.string().min(16),
  /** Any model on the gateway, e.g. claude-haiku-5-5, claude-sonnet-5-5, gpt-6.1-sol. */
  LLM_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  LLM_MODEL: z.string().default("claude-haiku-5-5"),
  /** Comma-separated backup models, tried in order when the chosen one fails (Admin → AI models can override). */
  LLM_FALLBACK_MODELS: z.preprocess(emptyToUndefined, z.string().optional()),
  LLM_BASE_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  /** auto (default), anthropic or openai. */
  LLM_API_STYLE: z.preprocess(emptyToUndefined, z.enum(["auto", "anthropic", "openai"]).optional()),
  RAZORPAY_KEY_ID: z.preprocess(emptyToUndefined, z.string().optional()),
  RAZORPAY_KEY_SECRET: z.preprocess(emptyToUndefined, z.string().optional()),
  RAZORPAY_WEBHOOK_SECRET: z.preprocess(emptyToUndefined, z.string().optional()),
  RESEND_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  EMAIL_FROM: z.preprocess(emptyToUndefined, z.string().optional()),
  /** Emails made admin when they sign in (first admin without a terminal). */
  ADMIN_EMAILS: z.preprocess(emptyToUndefined, z.string().optional()),
  CRON_SECRET: z.preprocess(emptyToUndefined, z.string().min(16).optional()),
  /** Web push (optional): create a key pair with `npx web-push generate-vapid-keys`. */
  VAPID_PRIVATE_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  VAPID_SUBJECT: z.preprocess(emptyToUndefined, z.string().optional()),
});

let cached: z.infer<typeof serverSchema> | undefined;

/** Validated server environment, parsed lazily so builds without secrets still work. */
export function serverEnv() {
  cached ??= serverSchema.parse(process.env);
  return cached;
}
