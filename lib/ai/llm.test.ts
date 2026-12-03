import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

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
afterEach(() => vi.unstubAllGlobals());

const sse = (chunks: unknown[]) =>
  new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });

describe("agent (OpenAI-compatible route)", () => {
  it("runs a tool the model asks for, sends the result back and streams the answer", async () => {
    const bodies: { messages: { role: string; content?: string | null; tool_call_id?: string }[]; tools: unknown[] }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        expect(url).toBe("https://gateway.example/v1/chat/completions");
        expect((init.headers as Record<string, string>).authorization).toBe("Bearer test-key");
        const body = JSON.parse(String(init.body));
        bodies.push(body);
        if (bodies.length === 1) {
          return sse([
            { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "calculate_emi", arguments: "" } }] } }] },
            { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"principal":500000,' } }] } }] },
            { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"annual_rate":12,"months":36}' } }] }, finish_reason: "tool_calls" }] },
          ]);
        }
        return sse([{ choices: [{ delta: { content: "Your EMI is " } }] }, { choices: [{ delta: { content: "₹16,607." }, finish_reason: "stop" }] }]);
      }),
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
    expect(events).toEqual([{ type: "tool", name: "calculate_emi" }, { type: "text", text: "Your EMI is " }, { type: "text", text: "₹16,607." }]);
    // The second request carries the assistant's tool call and the tool result.
    const second = bodies[1]!.messages;
    expect(second[0]).toEqual({ role: "system", content: "sys" });
    expect(second.at(-1)).toEqual({ role: "tool", tool_call_id: "call_1", content: '{"emi":16607}' });
    expect(bodies[0]!.tools).toHaveLength(1);
  });

  it("stops after the round limit even if the model keeps calling tools", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c", function: { name: "loop", arguments: "{}" } }] }, finish_reason: "tool_calls" }] }])),
    );
    const { agent } = await import("./llm");
    let runs = 0;
    for await (const e of agent({ system: "s", messages: [{ role: "user", content: "x" }], tools: [], maxRounds: 3, execute: async () => ++runs })) void e;
    expect(runs).toBe(3);
  });
});

describe("apiStyle", () => {
  it("routes Claude models to the Anthropic API and everything else to the OpenAI-compatible API", async () => {
    const { apiStyle } = await import("./llm");
    expect(apiStyle("claude-haiku-5-5")).toBe("anthropic");
    expect(apiStyle("claude-sonnet-4-6[1m]")).toBe("anthropic");
    expect(apiStyle("gpt-6.1-sol")).toBe("openai");
    process.env.LLM_API_STYLE = "openai";
    expect(apiStyle("claude-haiku-5-5")).toBe("openai");
    delete process.env.LLM_API_STYLE;
  });
});
