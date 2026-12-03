import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { serverEnv } from "@/lib/env.server";

/**
 * One way to call any language model the configured key can use (PRD §19:
 * provider is swappable). LLM_MODEL picks the model; LLM_BASE_URL points at
 * a gateway such as ScaleMax, which serves Claude and GPT models with one key.
 *   claude-*  -> Anthropic Messages API (gateway origin, e.g. https://api.scalemax.pro)
 *   others    -> OpenAI-compatible /v1/chat/completions on the same gateway
 */
export type ChatMessage = { role: "user" | "assistant"; content: string };
export type ChatRequest = { system: string; messages: ChatMessage[]; maxTokens?: number; model?: string };

export function llmConfigured(): boolean {
  return Boolean(serverEnv().LLM_API_KEY);
}

export function currentModel(): string {
  return serverEnv().LLM_MODEL;
}

/** Which API a model is called through. LLM_API_STYLE overrides the automatic choice. */
export function apiStyle(model: string): "anthropic" | "openai" {
  const forced = (process.env.LLM_API_STYLE ?? "").trim().toLowerCase();
  if (forced === "anthropic" || forced === "openai") return forced;
  return /claude/i.test(model) ? "anthropic" : "openai";
}
const isClaude = (model: string) => apiStyle(model) === "anthropic";

function anthropicClient() {
  const env = serverEnv();
  return new Anthropic({ apiKey: env.LLM_API_KEY, baseURL: env.LLM_BASE_URL, maxRetries: 2, timeout: 60_000 });
}

function openAiUrl(): string {
  const base = (serverEnv().LLM_BASE_URL ?? "https://api.openai.com").replace(/\/+$/, "");
  return base.endsWith("/v1") ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
}

async function openAiFetch(req: ChatRequest, stream: boolean, extra: Record<string, unknown> = {}): Promise<Response> {
  const env = serverEnv();
  const res = await fetch(openAiUrl(), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.LLM_API_KEY}` },
    body: JSON.stringify({
      model: req.model ?? env.LLM_MODEL,
      max_tokens: req.maxTokens ?? 1024,
      stream,
      messages: [{ role: "system", content: req.system }, ...req.messages],
      ...extra,
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`LLM request failed (${res.status})`);
  return res;
}

/** Whole reply as text. Returns null when no key is set or the model refuses. */
export async function complete(req: ChatRequest): Promise<string | null> {
  if (!llmConfigured()) return null;
  const model = req.model ?? serverEnv().LLM_MODEL;
  if (isClaude(model)) {
    const msg = await anthropicClient().messages.create({ model, max_tokens: req.maxTokens ?? 1024, system: req.system, messages: req.messages });
    if (msg.stop_reason === "refusal") return null;
    return msg.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim() || null;
  }
  const res = await openAiFetch(req, false);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content?.trim() || null;
}

/** Reply as a stream of text chunks. */
export async function* stream(req: ChatRequest): AsyncGenerator<string> {
  const model = req.model ?? serverEnv().LLM_MODEL;
  if (isClaude(model)) {
    const s = anthropicClient().messages.stream({ model, max_tokens: req.maxTokens ?? 1024, system: req.system, messages: req.messages });
    for await (const event of s) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
    }
    const final = await s.finalMessage();
    if (final.stop_reason === "refusal") yield "\n\nSorry, I can't help with that. Ask me about loans, EMIs or credit scores.";
    return;
  }
  const res = await openAiFetch(req, true);
  for await (const data of sseData(res)) {
    try {
      const chunk = JSON.parse(data) as { choices?: { delta?: { content?: string } }[] };
      const text = chunk.choices?.[0]?.delta?.content;
      if (text) yield text;
    } catch {
      // Ignore keep-alive or partial lines.
    }
  }
}

/** Pull the first JSON object out of a reply (models sometimes wrap it in a code fence). */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Tool calling (PRD §11). One loop for both API styles: the model may call
// server-side tools; their results go back to it; text is streamed as it comes.

export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };
export type AgentEvent = { type: "text"; text: string } | { type: "tool"; name: string } | { type: "refusal" };
export type AgentRequest = ChatRequest & {
  tools: ToolSpec[];
  /** Runs a tool. Returns a JSON-serialisable result; errors should be returned, not thrown. */
  execute: (name: string, input: unknown) => Promise<unknown>;
  maxRounds?: number;
};

async function* sseData(res: Response): AsyncGenerator<string> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data && data !== "[DONE]") yield data;
    }
  }
}

async function* anthropicAgent(req: AgentRequest, model: string): AsyncGenerator<AgentEvent> {
  const client = anthropicClient();
  const tools = req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Tool.InputSchema }));
  const messages: Anthropic.MessageParam[] = req.messages.map((m) => ({ role: m.role, content: m.content }));
  for (let round = 0; round < (req.maxRounds ?? 4); round++) {
    const s = client.messages.stream({ model, max_tokens: req.maxTokens ?? 1024, system: req.system, messages, tools });
    for await (const event of s) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield { type: "text", text: event.delta.text };
    }
    const final = await s.finalMessage();
    if (final.stop_reason === "refusal") {
      yield { type: "refusal" };
      return;
    }
    const calls = final.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (final.stop_reason !== "tool_use" || calls.length === 0) return;
    messages.push({ role: "assistant", content: final.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of calls) {
      yield { type: "tool", name: call.name };
      const out = await req.execute(call.name, call.input);
      results.push({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify(out) });
    }
    messages.push({ role: "user", content: results });
  }
}

type OpenAiToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

async function* openAiAgent(req: AgentRequest, model: string): AsyncGenerator<AgentEvent> {
  const tools = req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
  const messages: Record<string, unknown>[] = req.messages.map((m) => ({ role: m.role, content: m.content }));
  for (let round = 0; round < (req.maxRounds ?? 4); round++) {
    const res = await openAiFetch({ ...req, model, messages: [] }, true, { tools, messages: [{ role: "system", content: req.system }, ...messages] });
    const calls: OpenAiToolCall[] = [];
    let text = "";
    let finish: string | null = null;
    for await (const data of sseData(res)) {
      let chunk: { choices?: { delta?: { content?: string | null; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[] };
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      if (choice.delta?.content) {
        text += choice.delta.content;
        yield { type: "text", text: choice.delta.content };
      }
      for (const tc of choice.delta?.tool_calls ?? []) {
        const slot = (calls[tc.index] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
        if (tc.id) slot.id = tc.id;
        if (tc.function?.name) slot.function.name += tc.function.name;
        if (tc.function?.arguments) slot.function.arguments += tc.function.arguments;
      }
      if (choice.finish_reason) finish = choice.finish_reason;
    }
    const ready = calls.filter(Boolean);
    if (ready.length === 0 || (finish && finish !== "tool_calls" && finish !== "function_call")) return;
    messages.push({ role: "assistant", content: text || null, tool_calls: ready });
    for (const call of ready) {
      yield { type: "tool", name: call.function.name };
      let input: unknown = {};
      try {
        input = call.function.arguments ? JSON.parse(call.function.arguments) : {};
      } catch {
        input = {};
      }
      const out = await req.execute(call.function.name, input);
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(out) });
    }
  }
}

/** Chat with tools, streaming text, on whichever API the model uses. */
export function agent(req: AgentRequest): AsyncGenerator<AgentEvent> {
  const model = req.model ?? serverEnv().LLM_MODEL;
  return isClaude(model) ? anthropicAgent(req, model) : openAiAgent(req, model);
}
