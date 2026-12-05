/**
 * DPDP Act 2023 consents (PRD §4). Each grant or withdrawal is a new row in
 * `consents`; the latest row per type is the current state. Bump the version
 * whenever the wording changes so we know what each person agreed to.
 */
export const CONSENT_VERSION = "2026-12-v2";

export const consentTypes = ["data_processing", "ai_processing", "report_storage", "marketing"] as const;
export type ConsentType = (typeof consentTypes)[number];

export const consentCopy: Record<ConsentType, { title: string; body: string; requiredFor: string | null }> = {
  data_processing: {
    title: "Process my profile and report data",
    body: "LoanScope uses your profile and credit report to work out eligibility, safe amounts and rates, and to manage applications you submit.",
    requiredFor: "Needed to upload a report or apply",
  },
  ai_processing: {
    title: "Use AI on my data",
    body: "AI models read your report, predict eligibility and risk, and write explanations. Protected traits such as gender are never used by the models.",
    requiredFor: "Needed to upload a report or apply",
  },
  report_storage: {
    title: "Store my credit reports",
    body: "Keep uploaded reports in LoanScope's private database for up to 180 days, so an officer can check them. Withdrawing this deletes every stored report and its analysis.",
    requiredFor: "Needed to upload a report",
  },
  marketing: {
    title: "Product updates",
    body: "Occasional emails about new LoanScope features. Never shared with lenders or third parties.",
    requiredFor: null,
  },
};

/** Consents that must be granted before a report can be uploaded (Milestone 4). */
export const REQUIRED_FOR_UPLOAD: ConsentType[] = ["data_processing", "ai_processing", "report_storage"];

export type ConsentRow = { type: string; granted: boolean; granted_at: string | null; revoked_at: string | null; created_at: string };

/** Reduce the history to the current state per type. */
export function currentConsents(rows: ConsentRow[]): Record<ConsentType, ConsentRow | null> {
  const latest = Object.fromEntries(consentTypes.map((t) => [t, null])) as Record<ConsentType, ConsentRow | null>;
  for (const row of [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if ((consentTypes as readonly string[]).includes(row.type)) latest[row.type as ConsentType] = row;
  }
  return latest;
}
