/** Detect which bureau produced a report and whether it came via an aggregator. */
import type { Bureau } from "./types";

// Order matters: CIBIL reports mention other bureaus less often than the reverse.
const SIGNATURES: [Bureau, RegExp[]][] = [
  ["cibil", [/transunion cibil/g, /\bcibil score\b/g, /myscore\.cibil\.com/g, /\bcibil report\b/g]],
  ["crif", [/crif high mark/g, /powered by crif/g, /\bbureau:\s*crif\b/g, /\bcrif\b/g]],
  ["experian", [/\bexperian\b/g]],
  ["equifax", [/\bequifax\b/g]],
];

export function detectBureau(text: string): Bureau | null {
  const lower = text.toLowerCase();
  let best: Bureau | null = null;
  let bestScore = 0;
  for (const [bureau, patterns] of SIGNATURES) {
    const score = patterns.reduce((s, p) => s + (lower.match(p)?.length ?? 0), 0);
    if (score > bestScore) {
      best = bureau;
      bestScore = score;
    }
  }
  return best;
}

/** "aggregator" when another company issued a bureau's report ("Powered by CRIF"). */
export function detectSource(text: string, bureau: Bureau | null): "direct" | "aggregator" | null {
  if (bureau === null) return null;
  const lower = text.toLowerCase();
  return new RegExp(`powered by ${bureau}|reference id:\\s*po-`).test(lower) ? "aggregator" : "direct";
}
