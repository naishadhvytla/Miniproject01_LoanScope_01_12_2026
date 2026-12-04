import { describe, expect, it } from "vitest";
import { aiSettingsSchema, assistantPicker, DEFAULT_AI_SETTINGS, modelChain, parseFallbackList } from "./settings-schema";

describe("AI settings", () => {
  it("uses the environment model when nothing is chosen", () => {
    expect(modelChain(DEFAULT_AI_SETTINGS, "claude-haiku-5-5", [], "reports")).toEqual(["claude-haiku-5-5"]);
    expect(modelChain(DEFAULT_AI_SETTINGS, "claude-haiku-5-5", ["gpt-6.2-sol"], "reports")).toEqual(["claude-haiku-5-5", "gpt-6.2-sol"]);
  });

  it("orders the feature's model, the default and the backups, without repeats", () => {
    const s = aiSettingsSchema.parse({ defaultModel: "gpt-6.2-sol", purposeModels: { reports: "claude-opus-5-5" }, fallbackModels: ["claude-haiku-5-5", "gpt-6.2-sol"] });
    expect(modelChain(s, "env-model", ["ignored"], "reports")).toEqual(["claude-opus-5-5", "gpt-6.2-sol", "claude-haiku-5-5"]);
    expect(modelChain(s, "env-model", [], "insights")).toEqual(["gpt-6.2-sol", "claude-haiku-5-5"]);
  });

  it("honours an assistant pick only when the admin allowed it", () => {
    const s = aiSettingsSchema.parse({ defaultModel: "claude-haiku-5-5", assistantChoices: ["gpt-6.2-sol"] });
    expect(modelChain(s, "env", [], "assistant", "gpt-6.2-sol")[0]).toBe("gpt-6.2-sol");
    expect(modelChain(s, "env", [], "assistant", "claude-opus-5-5")[0]).toBe("claude-haiku-5-5");
    expect(modelChain(s, "env", [], "reports", "gpt-6.2-sol")[0]).toBe("claude-haiku-5-5");
  });

  it("builds the assistant picker with the assistant's own model first", () => {
    expect(assistantPicker(DEFAULT_AI_SETTINGS, "claude-haiku-5-5")).toEqual({ defaultModel: "claude-haiku-5-5", choices: [] });
    const s = aiSettingsSchema.parse({ purposeModels: { assistant: "gpt-6.2-sol" }, assistantChoices: ["claude-haiku-5-5", "gpt-6.2-sol"] });
    expect(assistantPicker(s, "env")).toEqual({ defaultModel: "gpt-6.2-sol", choices: ["gpt-6.2-sol", "claude-haiku-5-5"] });
  });

  it("validates model ids and limits", () => {
    expect(aiSettingsSchema.safeParse({ defaultModel: "rm -rf /" }).success).toBe(false);
    expect(aiSettingsSchema.parse({ defaultModel: "  ", purposeModels: { coach: "" } })).toMatchObject({ defaultModel: null, purposeModels: { coach: null } });
    expect(aiSettingsSchema.safeParse({ fallbackModels: ["a", "b", "c", "d", "e", "f"] }).success).toBe(false);
    expect(aiSettingsSchema.parse({ defaultModel: "claude-sonnet-4-6[1m]" }).defaultModel).toBe("claude-sonnet-4-6[1m]");
  });

  it("reads LLM_FALLBACK_MODELS", () => {
    expect(parseFallbackList(" gpt-6.2-sol, claude-haiku-5-5 ,,gpt-6.2-sol, bad id ")).toEqual(["gpt-6.2-sol", "claude-haiku-5-5"]);
    expect(parseFallbackList(undefined)).toEqual([]);
  });
});
