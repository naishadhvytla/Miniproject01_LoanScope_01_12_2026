import { describe, expect, it } from "vitest";
import { currentConsents } from "./consents";

describe("currentConsents", () => {
  it("takes the latest row per type", () => {
    const state = currentConsents([
      { type: "report_storage", granted: true, granted_at: "2026-12-01", revoked_at: null, created_at: "2026-12-01T10:00:00Z" },
      { type: "report_storage", granted: false, granted_at: null, revoked_at: "2026-12-02", created_at: "2026-12-02T10:00:00Z" },
      { type: "marketing", granted: true, granted_at: "2026-12-01", revoked_at: null, created_at: "2026-12-01T09:00:00Z" },
    ]);
    expect(state.report_storage?.granted).toBe(false);
    expect(state.marketing?.granted).toBe(true);
    expect(state.ai_processing).toBeNull();
  });
});
