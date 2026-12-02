"use client";

import { useSearchParams } from "next/navigation";

/** Read the calculator's starting values from the shared link (?a=1&b=2). */
export function useInitialParams(): Record<string, string> {
  return Object.fromEntries(useSearchParams().entries());
}
