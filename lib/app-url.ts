import "server-only";
import { serverEnv } from "@/lib/env.server";
import { publicEnv } from "@/lib/env";

/** The site's public address, for links in emails (confirmation, reset). */
export function appUrl(path = ""): string {
  const base = (serverEnv().APP_URL ?? publicEnv.NEXT_PUBLIC_APP_URL).replace(/\/+$/, "");
  return `${base}${path}`;
}
