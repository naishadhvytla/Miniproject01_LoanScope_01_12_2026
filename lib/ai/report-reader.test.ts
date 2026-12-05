import { describe, expect, it, vi } from "vitest";

vi.mock("./llm", () => ({ complete: vi.fn(), extractJson: vi.fn(), llmConfigured: () => true }));

describe("withTimeout", () => {
  it("gives up after the time limit so the rule-based reading is used", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { withTimeout } = await import("./report-reader");
    const slow = new Promise<string>((r) => setTimeout(() => r("late"), 10_000));
    const result = withTimeout(slow, 1_000, "test");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await result).toBeNull();
    vi.useRealTimers();
  });

  it("passes a fast answer through and turns errors into null", async () => {
    const { withTimeout } = await import("./report-reader");
    expect(await withTimeout(Promise.resolve("ok"), 1_000, "test")).toBe("ok");
    expect(await withTimeout(Promise.reject(new Error("down")), 1_000, "test")).toBeNull();
  });
});
