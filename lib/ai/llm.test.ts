import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The model chain and the model list come from Admin → AI models and the
// provider; here they are fixed so each test controls them.
const chain = vi.hoisted(() => ({ models: ["gpt-test"] as string[], info: {} as Record<string, unknown> }));
vi.mock("./settings", () => ({ modelsFor: async () => chain.models }));
vi.mock("./models", () => ({
  llmBaseUrl: () => process.env.LLM_BASE_URL?.replace(/\/+$/, "") || null,
  modelInfo: async (id: string) => chain.info[id] ?? null,
}));

beforeAll(() => {
  Object.assign(process.env, {
    DATABASE_URL: "postgres://x:x@localhost:5432/x",
    AUTH_URL: "http://localhost:9999",
    PAN_HASH_PEPPER: "test-pepper-1234567890",
    LLM_API_KEY: "test-key",
    LLM_BASE_URL: "https://gateway.example",
    LLM_MODEL: "gpt-test",
  });
});
beforeEach(() => {
  chain.models = ["gpt-test"];
  chain.info = {};
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const sse = (chunks: unknown[]) =>
  new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const reply = (text: string) => json({ choices: [{ message: { content: text } }] });
type Body = { model: string; max_tokens?: number; max_completion_tokens?: number; tools?: unknown[]; messages: { role: string; content?: unknown; tool_call_id?: string }[] };

function stubFetch(handler: (body: Body, n: number) => Response) {
  const bodies: Body[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe("https://gateway.example/v1/chat/completions");
      expect((init.headers as Record<string, string>).authorization).toBe("Bearer test-key");
      const body = JSON.parse(String(init.body)) as Body;
      bodies.push(body);
      return handler(body, bodies.length);
    }),
  );
  return bodies;
}

describe("agent", () => {
  it("runs a tool the model asks for, sends the result back and streams the answer", async () => {
    const bodies = stubFetch((_, n) =>
      n === 1
        ? sse([
            { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "calculate_emi", arguments: "" } }] } }] },
            { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"principal":500000,' } }] } }] },
            { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"annual_rate":12,"months":36}' } }] }, finish_reason: "tool_calls" }] },
          ])
        : sse([{ choices: [{ delta: { content: "Your EMI is " } }] }, { choices: [{ delta: { content: "₹16,607." }, finish_reason: "stop" }] }]),
    );
    const { agent } = await import("./llm");
    const calls: unknown[] = [];
    const events = [];
    for await (const e of agent({
      system: "sys",
      messages: [{ role: "user", content: "EMI?" }],
      tools: [{ name: "calculate_emi", description: "EMI", parameters: { type: "object" } }],
      execute: async (name, input) => {
        calls.push({ name, input });
        return { emi: 16607 };
      },
    })) events.push(e);

    expect(calls).toEqual([{ name: "calculate_emi", input: { principal: 500000, annual_rate: 12, months: 36 } }]);
    expect(events).toEqual([{ type: "model", model: "gpt-test" }, { type: "tool", name: "calculate_emi" }, { type: "text", text: "Your EMI is " }, { type: "text", text: "₹16,607." }]);
    const second = bodies[1]!.messages;
    expect(second[0]).toEqual({ role: "system", content: "sys" });
    expect(second.at(-1)).toEqual({ role: "tool", tool_call_id: "call_1", content: '{"emi":16607}' });
    expect(bodies[0]!.tools).toHaveLength(1);
  });

  it("stops after the round limit even if the model keeps calling tools", async () => {
    stubFetch(() => sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c", function: { name: "loop", arguments: "{}" } }] }, finish_reason: "tool_calls" }] }]));
    const { agent } = await import("./llm");
    let runs = 0;
    for await (const e of agent({ system: "s", messages: [{ role: "user", content: "x" }], tools: [], maxRounds: 3, execute: async () => ++runs })) void e;
    expect(runs).toBe(3);
  });

  it("moves to the backup model when the first one is unavailable, and says which model answered", async () => {
    chain.models = ["claude-opus-4-6", "gpt-backup"];
    const bodies = stubFetch((body) => (body.model === "claude-opus-4-6" ? json({ error: { message: "model not found" } }, 404) : sse([{ choices: [{ delta: { content: "Hi" }, finish_reason: "stop" }] }])));
    const { agent } = await import("./llm");
    const events = [];
    for await (const e of agent({ system: "s", messages: [{ role: "user", content: "x" }], tools: [], execute: async () => null })) events.push(e);
    expect(bodies.map((b) => b.model)).toEqual(["claude-opus-4-6", "gpt-backup"]);
    expect(events).toEqual([{ type: "model", model: "gpt-backup" }, { type: "text", text: "Hi" }]);
  });

  it("answers without tools on a model that has none", async () => {
    chain.info["plain-model"] = { id: "plain-model", chatCompletions: true, messages: false, tools: false, maxOutput: null };
    chain.models = ["plain-model"];
    const bodies = stubFetch(() => sse([{ choices: [{ delta: { content: "ok" } }] }]));
    const { agent } = await import("./llm");
    for await (const e of agent({ system: "s", messages: [{ role: "user", content: "x" }], tools: [{ name: "t", description: "t", parameters: {} }], execute: async () => null })) void e;
    expect(bodies[0]!.tools).toBeUndefined();
  });

  it("retries without tools when the model rejects them", async () => {
    const bodies = stubFetch((body) => (body.tools ? json({ error: { message: "tools are not supported for this model" } }, 400) : sse([{ choices: [{ delta: { content: "ok" } }] }])));
    const { agent } = await import("./llm");
    const text: string[] = [];
    for await (const e of agent({ system: "s", messages: [{ role: "user", content: "x" }], tools: [{ name: "t", description: "t", parameters: {} }], execute: async () => null })) {
      if (e.type === "text") text.push(e.text);
    }
    expect(bodies.map((b) => Boolean(b.tools))).toEqual([true, false]);
    expect(text).toEqual(["ok"]);
  });
});

describe("complete", () => {
  it("retries a busy model once, then uses the backup", async () => {
    chain.models = ["busy-model", "gpt-backup"];
    const bodies = stubFetch((body) => (body.model === "busy-model" ? new Response("bad gateway", { status: 502 }) : reply("From the backup.")));
    const { complete } = await import("./llm");
    expect(await complete({ system: "s", messages: [{ role: "user", content: "x" }] })).toBe("From the backup.");
    expect(bodies.map((b) => b.model)).toEqual(["busy-model", "busy-model", "gpt-backup"]);
  });

  it("throws when every model fails", async () => {
    chain.models = ["a-model", "b-model"];
    stubFetch(() => json({ error: { message: "invalid request" } }, 400));
    const { complete } = await import("./llm");
    await expect(complete({ system: "s", messages: [{ role: "user", content: "x" }] })).rejects.toThrow(/LLM request failed \(400\)/);
  });

  it("switches to max_completion_tokens for models that reject max_tokens", async () => {
    chain.models = ["o-reasoner"];
    const bodies = stubFetch((body) =>
      body.max_tokens !== undefined ? json({ error: { message: "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead." } }, 400) : reply("Done."),
    );
    const { complete } = await import("./llm");
    expect(await complete({ system: "s", messages: [{ role: "user", content: "x" }], maxTokens: 50 })).toBe("Done.");
    expect(bodies.map((b) => [b.max_tokens, b.max_completion_tokens])).toEqual([[50, undefined], [undefined, 50]]);
  });

  it("caps the output at the model's limit and reads content parts", async () => {
    chain.info["small-model"] = { id: "small-model", chatCompletions: true, messages: false, tools: true, maxOutput: 100 };
    chain.models = ["small-model"];
    const bodies = stubFetch(() => json({ choices: [{ message: { content: [{ type: "text", text: "Part one. " }, { type: "text", text: "Part two." }] } }] }));
    const { complete } = await import("./llm");
    expect(await complete({ system: "s", messages: [{ role: "user", content: "x" }], maxTokens: 8000 })).toBe("Part one. Part two.");
    expect(bodies[0]!.max_tokens).toBe(100);
  });

  it("uses exactly the given model for a test, with no backups", async () => {
    chain.models = ["should-not-be-used"];
    const bodies = stubFetch(() => new Response("down", { status: 503 }));
    const { testModel } = await import("./llm");
    const result = await testModel("gpt-6.2-sol");
    expect(result).toMatchObject({ ok: false, error: "The model failed (HTTP 503).", api: "openai" });
    expect(new Set(bodies.map((b) => b.model))).toEqual(new Set(["gpt-6.2-sol"]));
  });
});

describe("apiStyle", () => {
  it("sends every model through the gateway's OpenAI-compatible API unless the gateway lists it as Anthropic-only", async () => {
    const { apiStyle } = await import("./llm");
    expect(apiStyle("claude-haiku-5-5")).toBe("openai");
    expect(apiStyle("gpt-6.1-sol")).toBe("openai");
    expect(apiStyle("claude-only", { chatCompletions: false, messages: true })).toBe("anthropic");
  });

  it("without a gateway, uses Anthropic for Claude and OpenAI for the rest; LLM_API_STYLE overrides", async () => {
    const { apiStyle } = await import("./llm");
    const base = process.env.LLM_BASE_URL;
    delete process.env.LLM_BASE_URL;
    expect(apiStyle("claude-sonnet-5-5")).toBe("anthropic");
    expect(apiStyle("gpt-6.1-sol")).toBe("openai");
    process.env.LLM_BASE_URL = base;
    process.env.LLM_API_STYLE = "anthropic";
    expect(apiStyle("gpt-6.1-sol")).toBe("anthropic");
    delete process.env.LLM_API_STYLE;
  });
});
