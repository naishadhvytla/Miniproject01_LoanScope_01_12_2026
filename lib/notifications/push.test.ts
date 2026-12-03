import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ sql: vi.fn() }));
vi.mock("@/lib/env.server", () => ({ serverEnv: () => ({}) }));

const { pushPayload } = await import("./push");

describe("push payload", () => {
  it("keeps the text short and links only inside the app", () => {
    const p = JSON.parse(pushPayload({ title: "T".repeat(200), body: "B".repeat(400), link: "https://evil.example/x" }));
    expect(p.title).toHaveLength(80);
    expect(p.body).toHaveLength(160);
    expect(p.link).toBe("/notifications");
    expect(JSON.parse(pushPayload({ title: "EMI 2 is due", body: "Pay by 5 Jan", link: "/repayments/abc" })).link).toBe("/repayments/abc");
  });
});
