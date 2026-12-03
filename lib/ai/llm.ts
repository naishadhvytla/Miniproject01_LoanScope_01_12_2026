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

const isClaude = (model: string) => /^claude-/i.test(model);

function anthropicClient() {
  const env = serverEnv();
  return new Anthropic({ apiKey: env.LLM_API_KEY, baseURL: env.LLM_BASE_URL, maxRetries: 2, timeout: 60_000 });
}

function openAiUrl(): string {
  const base = (serverEnv().LLM_BASE_URL ?? "https://api.openai.com").replace(/\/+$/, "");
  return base.endsWith("/v1") ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
}

async function openAiFetch(req: ChatRequest, stream: boolean): Promise<Response> {
  const env = serverEnv();
  const res = await fetch(openAiUrl(), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.LLM_API_KEY}` },
    body: JSON.stringify({
      model: req.model ?? env.LLM_MODEL,
      max_tokens: req.maxTokens ?? 1024,
      stream,
      messages: [{ role: "system", content: req.system }, ...req.messages],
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
      const data = line.replace(/^data:\s*/, "").trim();
      if (!data || data === "[DONE]" || !line.startsWith("data:")) continue;
      try {
        const chunk = JSON.parse(data) as { choices?: { delta?: { content?: string } }[] };
        const text = chunk.choices?.[0]?.delta?.content;
        if (text) yield text;
      } catch {
        // Ignore keep-alive or partial lines.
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
