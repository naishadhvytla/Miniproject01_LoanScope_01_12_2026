import { afterEach, describe, expect, it } from "vitest";
import { availableProviders, getProvider, ManualUploadProvider, ProviderUnavailable, providers } from "./providers";

afterEach(() => {
  delete process.env.BUREAU_DIRECT_PULL;
});

describe("bureau providers", () => {
  it("offers only manual upload by default", () => {
    expect(availableProviders().map((p) => p.id)).toEqual(["manual"]);
    expect(() => getProvider("cibil")).toThrow(ProviderUnavailable);
  });

  it("lists the direct-pull stubs behind the feature flag, which still refuse to pull", async () => {
    process.env.BUREAU_DIRECT_PULL = "true";
    expect(availableProviders().map((p) => p.id)).toEqual(["manual", "cibil", "experian", "equifax", "crif", "account_aggregator"]);
    await expect(getProvider("crif").pull({ userId: "u", consentId: "c", panHash: "h" })).rejects.toThrow(/not connected yet/);
  });

  it("manual upload has no pull step", async () => {
    expect(providers[0]).toBeInstanceOf(ManualUploadProvider);
    await expect(new ManualUploadProvider().pull()).rejects.toThrow(/no pull step/);
  });
});
