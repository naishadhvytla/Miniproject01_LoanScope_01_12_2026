import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { serverEnv } from "@/lib/env.server";
import type { ModelInfo } from "./catalogue";
import { llmBaseUrl, modelInfo } from "./models";
import { modelsFor } from "./settings";
import type { AiPurpose } from "./settings-schema";

/**
 * One way to call any language model the configured key can use (PRD §19:
 * provider is swappable).
 *
 * Which model: Admin → AI models picks a default, a model per feature
 * (`purpose`), backup models and the models customers may pick in the
 * assistant; LLM_MODEL / LLM_FALLBACK_MODELS are the defaults before that.
 *
 * Which API: with a gateway (LLM_BASE_URL, e.g. ScaleMax) every chat model is
 * called through the OpenAI-compatible /v1/chat/completions, which gateways
 * serve for Claude, GPT and the rest alike; a model the gateway lists as
 * Anthropic-only uses the Messages API. Without a gateway, claude-* models go
 * to Anthropic and the rest to OpenAI. LLM_API_STYLE forces one API.
 *
 * Failures: a busy or failing model is retried once, then the next model in
 * the chain is used (only before any text was streamed).
 */
export type ChatMessage = { role: "user" | "assistant"; content: string };
export type ChatRequest = {
  system: string;
  messages: ChatMessage[];
  maxTokens?: number;
  /** Which feature is calling; picks the model chain set in Admin → AI models. */
  purpose?: AiPurpose;
  /** Model chosen by the customer in the assistant (used only if an admin allowed it). */
  requestedModel?: string | null;
  /** Exactly this model, no backups (admin "Test"). */
  model?: string;
};

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly model: string,
    readonly code: "transient" | "model" | "tools_unsupported" | "other" = "other",
  ) {
    super(message);
    this.name = "LlmError";
  }
}

export function llmConfigured(): boolean {
  return Boolean(serverEnv().LLM_API_KEY);
}

/** The environment's default model (before any admin choice). */
export function currentModel(): string {
  return serverEnv().LLM_MODEL;
}

/** Which API a model is called through. */
export function apiStyle(model: string, info?: Pick<ModelInfo, "chatCompletions" | "messages"> | null): "anthropic" | "openai" {
  const forced = (process.env.LLM_API_STYLE ?? "").trim().toLowerCase();
  if (forced === "anthropic" || forced === "openai") return forced;
  if (llmBaseUrl()) return info && !info.chatCompletions && info.messages ? "anthropic" : "openai";
  return /claude/i.test(model) ? "anthropic" : "openai";
}

async function chainFor(req: ChatRequest): Promise<string[]> {
  if (req.model) return [req.model];
  return modelsFor(req.purpose ?? "assistant", req.requestedModel);
}

const outputCap = (req: ChatRequest, info: ModelInfo | null) => Math.max(1, Math.min(req.maxTokens ?? 1024, info?.maxOutput ?? Number.MAX_SAFE_INTEGER));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function classify(status: number | null, body: string): LlmError["code"] {
  if (status === null || status === 408 || status === 409 || status === 425 || status === 429 || status >= 500) return "transient";
  if (status === 404 || /model/i.test(body)) return "model";
  return "other";
}

// ---------------------------------------------------------------------------
// Anthropic Messages API

function anthropicClient() {
  const env = serverEnv();
  return new Anthropic({ apiKey: env.LLM_API_KEY, baseURL: llmBaseUrl() ?? undefined, maxRetries: 0, timeout: 90_000 });
}

function anthropicError(err: unknown, model: string): LlmError {
  if (err instanceof LlmError) return err;
  const status = err instanceof Anthropic.APIError ? (err.status ?? null) : null;
  const message = err instanceof Error ? err.message : "error";
  return new LlmError(`LLM request failed (${status ?? "no response"})`, status, model, classify(status, message));
}

// ---------------------------------------------------------------------------
// OpenAI-compatible /v1/chat/completions

function openAiUrl(): string {
  const base = llmBaseUrl() ?? "https://api.openai.com";
  return base.endsWith("/v1") ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
}

/** Remembers models that want max_completion_tokens instead of max_tokens. */
const completionTokenModels = new Set<string>();

async function openAiFetch(model: string, body: Record<string, unknown>, maxTokens: number): Promise<Response> {
  const send = (useCompletionTokens: boolean) =>
    fetch(openAiUrl(), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${serverEnv().LLM_API_KEY}` },
      body: JSON.stringify({ model, ...(useCompletionTokens ? { max_completion_tokens: maxTokens } : { max_tokens: maxTokens }), ...body }),
      signal: AbortSignal.timeout(120_000),
    });
  let res: Response;
  try {
    res = await send(completionTokenModels.has(model));
  } catch {
    throw new LlmError("LLM request failed (no response)", null, model, "transient");
  }
  if (res.ok) return res;
  const text = await res.text().catch(() => "");
  // Reasoning models (o-series, some GPT-5+) reject max_tokens: retry once with max_completion_tokens.
  if (res.status === 400 && /max_tokens/i.test(text) && !completionTokenModels.has(model)) {
    completionTokenModels.add(model);
    return openAiFetch(model, body, maxTokens);
  }
  if (res.status === 400 && body.tools && /tool|function/i.test(text)) throw new LlmError("This model does not support tools", 400, model, "tools_unsupported");
  throw new LlmError(`LLM request failed (${res.status})`, res.status, model, classify(res.status, text));
}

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

/** A message's text, whether the provider sends a string or content parts. */
function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : "")).join("");
  return "";
}

// ---------------------------------------------------------------------------
// Trying the chain: retry a transient failure once, then move to the next model.

async function attempt<T>(model: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (!(err instanceof LlmError) || err.code !== "transient") throw err;
    await wait(800);
    return run();
  }
}

function logFallback(err: unknown, model: string, next: string | undefined) {
  if (!next) return;
  const status = err instanceof LlmError ? err.status : null;
  console.warn("llm_fallback", { from: model, to: next, status });
}

// ---------------------------------------------------------------------------
// Public API

async function completeOne(req: ChatRequest, model: string): Promise<string | null> {
  const info = await modelInfo(model);
  const maxTokens = outputCap(req, info);
  if (apiStyle(model, info) === "anthropic") {
    try {
      const msg = await anthropicClient().messages.create({ model, max_tokens: maxTokens, system: req.system, messages: req.messages });
      if (msg.stop_reason === "refusal") return null;
      return msg.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim() || null;
    } catch (err) {
      throw anthropicError(err, model);
    }
  }
  const res = await openAiFetch(model, { stream: false, messages: [{ role: "system", content: req.system }, ...req.messages] }, maxTokens);
  const data = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: unknown; refusal?: string | null } }[] };
  const message = data.choices?.[0]?.message;
  if (message?.refusal) return null;
  return textOf(message?.content).trim() || null;
}

/** Whole reply as text. Returns null when no key is set or the model refuses. Throws only when every model failed. */
export async function complete(req: ChatRequest): Promise<string | null> {
  if (!llmConfigured()) return null;
  const chain = await chainFor(req);
  let last: unknown;
  for (const [i, model] of chain.entries()) {
    try {
      return await attempt(model, () => completeOne(req, model));
    } catch (err) {
      last = err;
      logFallback(err, model, chain[i + 1]);
    }
  }
  throw last;
}

async function* streamOne(req: ChatRequest, model: string): AsyncGenerator<string> {
  const info = await modelInfo(model);
  const maxTokens = outputCap(req, info);
  if (apiStyle(model, info) === "anthropic") {
    try {
      const s = anthropicClient().messages.stream({ model, max_tokens: maxTokens, system: req.system, messages: req.messages });
      for await (const event of s) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
      }
      const final = await s.finalMessage();
      if (final.stop_reason === "refusal") yield "\n\nSorry, I can't help with that. Ask me about loans, EMIs or credit scores.";
    } catch (err) {
      throw anthropicError(err, model);
    }
    return;
  }
  const res = await openAiFetch(model, { stream: true, messages: [{ role: "system", content: req.system }, ...req.messages] }, maxTokens);
  for await (const data of sseData(res)) {
    try {
      const chunk = JSON.parse(data) as { choices?: { delta?: { content?: unknown } }[] };
      const text = textOf(chunk.choices?.[0]?.delta?.content);
      if (text) yield text;
    } catch {
      // Ignore keep-alive or partial lines.
    }
  }
}

/** Reply as a stream of text chunks, falling back to the next model if one fails before answering. */
export async function* stream(req: ChatRequest): AsyncGenerator<string> {
  for await (const { value } of tryChain(await chainFor(req), (model) => streamOne(req, model))) yield value;
}

/**
 * Runs a streaming call down the model chain. A model that fails before its
 * first output is retried once if the failure was transient, then the next
 * model is tried; after output has started, errors are passed on.
 */
async function* tryChain<T>(chain: string[], run: (model: string) => AsyncGenerator<T>): AsyncGenerator<{ model: string; value: T; first: boolean }> {
  for (const [i, model] of chain.entries()) {
    for (let tries = 0; ; tries++) {
      let started = false;
      try {
        for await (const value of run(model)) {
          yield { model, value, first: !started };
          started = true;
        }
        return;
      } catch (err) {
        if (started) throw err;
        if (tries === 0 && err instanceof LlmError && err.code === "transient") {
          await wait(800);
          continue;
        }
        if (i === chain.length - 1) throw err;
        logFallback(err, model, chain[i + 1]);
        break;
      }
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

/** Admin "Test": one short call to exactly this model. */
export async function testModel(model: string): Promise<{ ok: boolean; ms: number; reply?: string; error?: string; api: "anthropic" | "openai" }> {
  const info = await modelInfo(model);
  const api = apiStyle(model, info);
  const started = Date.now();
  try {
    const reply = await complete({
      model,
      system: "You are a connection test. Reply with one short sentence.",
      messages: [{ role: "user", content: "Say hello to the LoanScope admin and name the model you are, if you know it." }],
      maxTokens: 60,
    });
    return reply ? { ok: true, ms: Date.now() - started, reply: reply.slice(0, 300), api } : { ok: false, ms: Date.now() - started, error: "The model gave no answer.", api };
  } catch (err) {
    const status = err instanceof LlmError ? err.status : null;
    return { ok: false, ms: Date.now() - started, error: status ? `The model failed (HTTP ${status}).` : "The model did not respond.", api };
  }
}

// ---------------------------------------------------------------------------
// Tool calling (PRD §11). One loop for both API styles: the model may call
// server-side tools; their results go back to it; text is streamed as it comes.

export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };
export type AgentEvent = { type: "text"; text: string } | { type: "tool"; name: string } | { type: "refusal" } | { type: "model"; model: string };
export type AgentRequest = ChatRequest & {
  tools: ToolSpec[];
  /** Runs a tool. Returns a JSON-serialisable result; errors should be returned, not thrown. */
  execute: (name: string, input: unknown) => Promise<unknown>;
  maxRounds?: number;
};

async function* anthropicAgent(req: AgentRequest, model: string, maxTokens: number): AsyncGenerator<AgentEvent> {
  const client = anthropicClient();
  const tools = req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Tool.InputSchema }));
  const messages: Anthropic.MessageParam[] = req.messages.map((m) => ({ role: m.role, content: m.content }));
  try {
    for (let round = 0; round < (req.maxRounds ?? 4); round++) {
      const s = client.messages.stream({ model, max_tokens: maxTokens, system: req.system, messages, ...(tools.length ? { tools } : {}) });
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
  } catch (err) {
    throw anthropicError(err, model);
  }
}

type OpenAiToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

async function* openAiAgent(req: AgentRequest, model: string, maxTokens: number): AsyncGenerator<AgentEvent> {
  const tools = req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
  const messages: Record<string, unknown>[] = req.messages.map((m) => ({ role: m.role, content: m.content }));
  for (let round = 0; round < (req.maxRounds ?? 4); round++) {
    const res = await openAiFetch(
      model,
      { stream: true, ...(tools.length ? { tools } : {}), messages: [{ role: "system", content: req.system }, ...messages] },
      maxTokens,
    );
    const calls: OpenAiToolCall[] = [];
    let text = "";
    let finish: string | null = null;
    for await (const data of sseData(res)) {
      let chunk: { choices?: { delta?: { content?: unknown; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[] };
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      const piece = textOf(choice.delta?.content);
      if (piece) {
        text += piece;
        yield { type: "text", text: piece };
      }
      for (const tc of choice.delta?.tool_calls ?? []) {
        const slot = (calls[tc.index] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
        if (tc.id) slot.id = tc.id;
        if (tc.function?.name) slot.function.name += tc.function.name;
        if (tc.function?.arguments) slot.function.arguments += tc.function.arguments;
      }
      if (choice.finish_reason) finish = choice.finish_reason;
    }
    if (finish === "content_filter" && !text) {
      yield { type: "refusal" };
      return;
    }
    const ready = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${round}_${i}` }));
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

async function* agentOne(req: AgentRequest, model: string): AsyncGenerator<AgentEvent> {
  const info = await modelInfo(model);
  const maxTokens = outputCap(req, info);
  // A model listed without tool support still answers, just without tools.
  const withTools = info && !info.tools ? { ...req, tools: [] } : req;
  const run = (r: AgentRequest) => (apiStyle(model, info) === "anthropic" ? anthropicAgent(r, model, maxTokens) : openAiAgent(r, model, maxTokens));
  try {
    yield* run(withTools);
  } catch (err) {
    if (err instanceof LlmError && err.code === "tools_unsupported" && withTools.tools.length) yield* run({ ...req, tools: [] });
    else throw err;
  }
}

/**
 * Chat with tools, streaming text, on whichever API the model uses. Emits a
 * "model" event with the model that answered; if a model fails before its
 * first output, the next model in the chain is tried.
 */
export async function* agent(req: AgentRequest): AsyncGenerator<AgentEvent> {
  for await (const { model, value, first } of tryChain(await chainFor(req), (m) => agentOne(req, m))) {
    if (first) yield { type: "model", model };
    yield value;
  }
}
