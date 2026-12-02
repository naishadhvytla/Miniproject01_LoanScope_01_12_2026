import "server-only";
import { publicEnv } from "@/lib/env";

/**
 * Which sign-in providers the Supabase project has switched on. Read from the
 * public /auth/v1/settings endpoint so the login page never offers a button
 * that would fail. Cached for 5 minutes.
 */
export async function getAuthProviders(): Promise<{ google: boolean; phone: boolean }> {
  try {
    const res = await fetch(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY },
      next: { revalidate: 300 },
    });
    if (!res.ok) throw new Error(String(res.status));
    const settings = (await res.json()) as { external?: Record<string, boolean> };
    return { google: Boolean(settings.external?.google), phone: Boolean(settings.external?.phone) };
  } catch {
    // If the check fails, show both and let Supabase report the real error.
    return { google: true, phone: true };
  }
}
