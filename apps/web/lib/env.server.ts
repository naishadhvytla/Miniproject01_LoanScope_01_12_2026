import "server-only";
import { z } from "zod";

// Server-only secrets. Importing this file from a client component fails the
// build ("server-only"), which keeps keys out of the browser bundle.
const serverSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  PAN_HASH_PEPPER: z.string().min(16),
  ML_SERVICE_URL: z.url().optional(),
  ML_SERVICE_SECRET: z.string().optional(),
  LLM_PROVIDER: z.enum(["anthropic"]).default("anthropic"),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().default("claude-haiku-5-5"),
  LLM_BASE_URL: z.url().optional().or(z.literal("").transform(() => undefined)),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  CRON_SECRET: z.string().optional(),
});

let cached: z.infer<typeof serverSchema> | undefined;

/** Validated server environment, parsed lazily so builds without secrets still work. */
export function serverEnv() {
  cached ??= serverSchema.parse(process.env);
  return cached;
}
