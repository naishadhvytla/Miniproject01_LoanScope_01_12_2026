/**
 * How a credit report reaches LoanScope. Today the customer uploads the PDF
 * they downloaded from a bureau (ManualUploadProvider). Direct bureau pulls
 * and RBI Account Aggregator consent flows need commercial agreements and
 * credentials, so they exist only as stubs behind BUREAU_DIRECT_PULL.
 *
 * Every provider hands back PDF bytes, so all reports go through the same
 * reading, verification and tamper checks (lib/reports).
 */
export type BureauId = "cibil" | "experian" | "equifax" | "crif" | "account_aggregator" | "manual";

export type PullRequest = { userId: string; consentId: string; panHash: string };
export type PulledReport = { bytes: Uint8Array; mimeType: "application/pdf"; bureau: BureauId };

export interface BureauProvider {
  readonly id: BureauId;
  readonly label: string;
  /** Can a customer use this provider right now? */
  available(): boolean;
  /** Fetch a fresh report with the customer's recorded consent. */
  pull(request: PullRequest): Promise<PulledReport>;
}

export class ProviderUnavailable extends Error {
  constructor(public provider: BureauId) {
    super(`${provider} is not connected yet. Upload the report PDF instead.`);
  }
}

/** The customer uploads the PDF; there is nothing to pull. */
export class ManualUploadProvider implements BureauProvider {
  readonly id = "manual" as const;
  readonly label = "Upload a PDF you downloaded";
  available() {
    return true;
  }
  async pull(): Promise<PulledReport> {
    throw new Error("Manual upload has no pull step: the file comes from the upload form.");
  }
}

/** Placeholder for a bureau or Account Aggregator integration (needs a contract and API keys). */
export class DirectPullStub implements BureauProvider {
  constructor(readonly id: Exclude<BureauId, "manual">, readonly label: string, private readonly enabled: () => boolean) {}
  available() {
    return this.enabled();
  }
  async pull(): Promise<PulledReport> {
    throw new ProviderUnavailable(this.id);
  }
}

const directPullEnabled = () => process.env.BUREAU_DIRECT_PULL === "true";

export const providers: BureauProvider[] = [
  new ManualUploadProvider(),
  new DirectPullStub("cibil", "TransUnion CIBIL", directPullEnabled),
  new DirectPullStub("experian", "Experian India", directPullEnabled),
  new DirectPullStub("equifax", "Equifax India", directPullEnabled),
  new DirectPullStub("crif", "CRIF High Mark", directPullEnabled),
  new DirectPullStub("account_aggregator", "Account Aggregator (RBI framework)", directPullEnabled),
];

export function availableProviders(list: BureauProvider[] = providers): BureauProvider[] {
  return list.filter((p) => p.available());
}

export function getProvider(id: BureauId, list: BureauProvider[] = providers): BureauProvider {
  const p = list.find((x) => x.id === id);
  if (!p || !p.available()) throw new ProviderUnavailable(id);
  return p;
}
