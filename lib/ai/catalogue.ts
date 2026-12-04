/**
 * The chat models an API key can use, read from the provider's model list
 * (`GET /v1/models`). Gateways such as ScaleMax describe each model's
 * capabilities; plain OpenAI or Anthropic lists only give ids, so those are
 * classified by name. Pure helpers here; the cached fetch is in models.ts.
 */
export type ModelInfo = {
  id: string;
  name: string;
  provider: string | null;
  /** Can be called through the OpenAI-compatible /v1/chat/completions API. */
  chatCompletions: boolean;
  /** Can be called through the Anthropic Messages API. */
  messages: boolean;
  tools: boolean;
  streaming: boolean;
  reasoning: boolean;
  contextWindow: number | null;
  maxOutput: number | null;
};

/** Model ids look like "claude-haiku-5-5", "gpt-6.1-sol", "claude-sonnet-4-6[1m]", "models/gemini-2.5-pro". */
export const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]{0,99}$/;

const NOT_CHAT = /(embed|image|video|tts|whisper|transcri|dall-e|moderation|audio|speech|rerank|imagine|banana|seedance|veo|muse)/i;
const CHAT_NAME = /(claude|fable|gpt|^o\d|chatgpt|gemini|gemma|llama|mistral|mixtral|codestral|grok|deepseek|qwen|command|phi|kimi|glm|codex|sonar|nova)/i;

type Raw = Record<string, unknown> & { id?: unknown; capabilities?: Record<string, unknown> };
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Chat models from a /v1/models response (OpenAI `{data: [...]}`, Anthropic `{data: [...]}` or a bare array). */
export function parseModelList(json: unknown): ModelInfo[] {
  const list: unknown[] = Array.isArray(json) ? json : Array.isArray((json as { data?: unknown })?.data) ? (json as { data: unknown[] }).data : [];
  const out = new Map<string, ModelInfo>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const m = item as Raw;
    const id = str(m.id);
    if (!id || !MODEL_ID.test(id)) continue;
    const availability = str(m.availability);
    if (availability && availability !== "available") continue;
    const caps = m.capabilities && typeof m.capabilities === "object" ? m.capabilities : null;
    const flag = (k: string) => (caps ? caps[k] === true : null);
    let chatCompletions: boolean;
    let messages: boolean;
    if (caps) {
      if (caps.embeddings === true || caps.image_generation === true || caps.video_generation === true) continue;
      chatCompletions = flag("chat_completions") === true;
      messages = flag("messages") === true;
      if (!chatCompletions && !messages && flag("chat") !== true) continue;
      // "chat" without a named API: assume the OpenAI-compatible one.
      if (!chatCompletions && !messages) chatCompletions = true;
    } else {
      if (NOT_CHAT.test(id) || !CHAT_NAME.test(id)) continue;
      const claude = /claude/i.test(id);
      chatCompletions = !claude || m.type !== "model";
      messages = claude;
    }
    out.set(id, {
      id,
      name: str(m.display_name) ?? str(m.name) ?? id,
      provider: str(m.provider) ?? str(m.owned_by),
      chatCompletions,
      messages,
      tools: caps ? flag("tools") === true || flag("native_tool_calls") === true : true,
      streaming: caps ? flag("streaming") !== false : true,
      reasoning: caps ? flag("reasoning") === true : /^o\d|reason|think/i.test(id),
      contextWindow: num(m.context_window) ?? num(m.max_input_tokens),
      maxOutput: num(m.max_output_tokens) ?? num(m.max_tokens),
    });
  }
  return [...out.values()].sort((a, b) => familyRank(a.id) - familyRank(b.id) || a.name.localeCompare(b.name, "en", { numeric: true }));
}

function familyRank(id: string): number {
  if (/claude|fable/i.test(id)) return 0;
  if (/gpt|^o\d|codex/i.test(id)) return 1;
  if (/gemini|gemma/i.test(id)) return 2;
  return 3;
}

/** "claude-haiku-5-5[1m]" and "claude-haiku-5-5" are the same model (the suffix picks a context-window variant). */
export const baseModelId = (id: string) => id.replace(/\[[^\]]*\]$/, "").toLowerCase();

/** The catalogue entry for an id: exact match first, then the same model without/with a variant suffix. */
export function findModel<T extends { id: string }>(models: T[], id: string): T | undefined {
  return models.find((m) => m.id === id) ?? models.find((m) => baseModelId(m.id) === baseModelId(id));
}

/** A short group label for the admin page and the assistant picker. */
export function modelFamily(m: Pick<ModelInfo, "id" | "provider">): string {
  if (/claude|fable/i.test(m.id)) return "Claude";
  if (/gpt|^o\d|codex/i.test(m.id)) return "GPT";
  if (/gemini|gemma/i.test(m.id)) return "Gemini";
  if (/llama/i.test(m.id)) return "Llama";
  if (/mistral|mixtral|codestral/i.test(m.id)) return "Mistral";
  if (/grok/i.test(m.id)) return "Grok";
  if (/deepseek/i.test(m.id)) return "DeepSeek";
  return m.provider ? m.provider[0]!.toUpperCase() + m.provider.slice(1) : "Other";
}
