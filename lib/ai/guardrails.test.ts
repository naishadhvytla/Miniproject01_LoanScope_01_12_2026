import { describe, expect, it } from "vitest";
import { chatSchema, isHaikuModel, maskPii, systemPrompt } from "./guardrails";

describe("assistant guardrails", () => {
  it("only allows Claude Haiku models", () => {
    expect(isHaikuModel("claude-haiku-5-5")).toBe(true);
    expect(isHaikuModel("claude-sonnet-5-5")).toBe(false);
  });
  it("masks PAN, Aadhaar, card and phone numbers", () => {
    expect(maskPii("PAN ABCDE1234F, aadhaar 1234 5678 9012, card 4111111111111111, call 9876543210")).toBe(
      "PAN [PAN], aadhaar [AADHAAR/CARD], card [NUMBER], call [PHONE]",
    );
  });
  it("validates chat input", () => {
    expect(chatSchema.safeParse({ messages: [{ role: "user", content: "hi" }] }).success).toBe(true);
    expect(chatSchema.safeParse({ messages: [{ role: "assistant", content: "hi" }] }).success).toBe(false);
    expect(chatSchema.safeParse({ messages: [{ role: "user", content: "x".repeat(2001) }] }).success).toBe(false);
  });
  it("puts user data in a context block and keeps the safety rules", () => {
    const p = systemPrompt("hi", "Score 782");
    expect(p).toContain("<user_context>\nScore 782\n</user_context>");
    expect(p).toContain("Never promise or guarantee approval");
    expect(p).toContain("Reply in Hindi.");
  });
});
