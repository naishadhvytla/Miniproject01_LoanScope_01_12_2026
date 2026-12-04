import { describe, expect, it } from "vitest";
import { modelFamily, parseModelList } from "./catalogue";

const caps = (c: Record<string, unknown>) => ({ capabilities: c });

describe("parseModelList", () => {
  it("keeps chat models from a gateway list with capabilities and skips image, video and embedding models", () => {
    const models = parseModelList({
      object: "list",
      data: [
        { id: "claude-haiku-5-5[1m]", display_name: "Claude Haiku 5.5", provider: "anthropic", availability: "available", max_output_tokens: 128000, context_window: 1000000, ...caps({ chat: true, chat_completions: true, messages: true, tools: true, streaming: true, reasoning: false }) },
        { id: "gpt-6.2-sol", display_name: "GPT-6.2 Sol", provider: "scalemax", availability: "available", ...caps({ chat: true, chat_completions: true, tools: true, reasoning: true }) },
        { id: "fable-5[1m]", display_name: "Fable 5", provider: "anthropic", ...caps({ chat_completions: true, messages: true, tools: true }) },
        { id: "only-messages", ...caps({ messages: true, tools: false }) },
        { id: "text-embedding-3-small", ...caps({ chat: false, chat_completions: false, embeddings: true }) },
        { id: "nano-banana", ...caps({ image_generation: true }) },
        { id: "veo-3.1", ...caps({ video_generation: true }) },
        { id: "claude-retired", availability: "deprecated", ...caps({ chat: true, chat_completions: true }) },
        { id: "bad id with spaces", ...caps({ chat: true }) },
      ],
    });
    expect(models.map((m) => m.id)).toEqual(["claude-haiku-5-5[1m]", "fable-5[1m]", "gpt-6.2-sol", "only-messages"]);
    expect(models[0]).toMatchObject({ name: "Claude Haiku 5.5", chatCompletions: true, messages: true, tools: true, reasoning: false, maxOutput: 128000, contextWindow: 1000000 });
    expect(models.find((m) => m.id === "only-messages")).toMatchObject({ chatCompletions: false, messages: true, tools: false });
  });

  it("classifies plain OpenAI and Anthropic lists by name", () => {
    const openai = parseModelList({ data: [{ id: "gpt-4.1", object: "model", owned_by: "openai" }, { id: "o3-mini", object: "model" }, { id: "whisper-1", object: "model" }, { id: "dall-e-3", object: "model" }] });
    expect(openai.map((m) => m.id)).toEqual(["gpt-4.1", "o3-mini"]);
    expect(openai.find((m) => m.id === "o3-mini")!.reasoning).toBe(true);
    const anthropic = parseModelList({ data: [{ id: "claude-sonnet-5-5", type: "model", display_name: "Claude Sonnet 5.5" }] });
    expect(anthropic[0]).toMatchObject({ id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", messages: true, chatCompletions: false });
  });

  it("accepts a bare array and ignores junk", () => {
    expect(parseModelList([{ id: "gemini-2.5-pro" }, null, 3, { nope: true }]).map((m) => m.id)).toEqual(["gemini-2.5-pro"]);
    expect(parseModelList(null)).toEqual([]);
  });

  it("groups models into families", () => {
    expect(modelFamily({ id: "fable-5.2", provider: "anthropic" })).toBe("Claude");
    expect(modelFamily({ id: "codex-auto-review", provider: "scalemax" })).toBe("GPT");
    expect(modelFamily({ id: "llama-4", provider: null })).toBe("Llama");
    expect(modelFamily({ id: "something", provider: "acme" })).toBe("Acme");
  });
});

describe("findModel", () => {
  it("matches a model with or without its variant suffix, preferring an exact match", async () => {
    const { findModel } = await import("./catalogue");
    const list = [{ id: "claude-haiku-5-5[1m]" }, { id: "gpt-6.2-sol" }, { id: "gpt-6.2-sol[fast]" }];
    expect(findModel(list, "claude-haiku-5-5")?.id).toBe("claude-haiku-5-5[1m]");
    expect(findModel(list, "gpt-6.2-sol")?.id).toBe("gpt-6.2-sol");
    expect(findModel(list, "Claude-Haiku-5-5[200k]")?.id).toBe("claude-haiku-5-5[1m]");
    expect(findModel(list, "gpt-7")).toBeUndefined();
  });
});
