import { z } from "zod";

// Public variables are inlined into the browser bundle by Next.js, so they
// must be read with their literal names (process.env.NEXT_PUBLIC_X).
const publicSchema = z.object({
  // supabase-js appends /rest/v1, /auth/v1, etc. itself, so keep only the
  // origin. A value copied as the REST endpoint (".../rest/v1/") would
  // otherwise produce "Invalid path specified in request URL" errors.
  NEXT_PUBLIC_SUPABASE_URL: z
    .string()
    .trim()
    .pipe(z.url())
    .transform((value) => new URL(value).origin),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
});

export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
});
