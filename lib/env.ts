import { z } from "zod";

// Public variables are inlined into the browser bundle by Next.js, so they
// must be read with their literal names (process.env.NEXT_PUBLIC_X).
const publicSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
  /** Shown on the login page when Voroa Auth has Google enabled. */
  NEXT_PUBLIC_GOOGLE_LOGIN: z.enum(["on", "off"]).default("off"),
});

export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || undefined,
  NEXT_PUBLIC_GOOGLE_LOGIN: process.env.NEXT_PUBLIC_GOOGLE_LOGIN || undefined,
});
