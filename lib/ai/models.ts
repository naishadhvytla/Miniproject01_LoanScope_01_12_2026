import "server-only";
import { serverEnv } from "@/lib/env.server";
import { findModel, parseModelList, type ModelInfo } from "./catalogue";

/**
 * The chat models the configured key can use, from the provider's
 * GET /v1/models. Cached for 10 minutes; an admin can refresh it.
 */
const TTL_MS = 10 * 60_000;
let cache: { at: number; models: ModelInfo[]; error: string | null } | null = null;

export function llmBaseUrl(): string | null {
  return serverEnv().LLM_BASE_URL?.replace(/\/+$/, "") ?? null;
}

function modelsUrl(): { url: string; anthropic: boolean } {
  const base = llmBaseUrl();
  if (base) return { url: base.endsWith("/v1") ? `${base}/models` : `${base}/v1/models`, anthropic: false };
  // No gateway: the provider's own API, picked by the default model's name.
  return /claude/i.test(serverEnv().LLM_MODEL)
    ? { url: "https://api.anthropic.com/v1/models?limit=1000", anthropic: true }
    : { url: "https://api.openai.com/v1/models", anthropic: false };
}

export async function listModels({ refresh = false } = {}): Promise<{ models: ModelInfo[]; error: string | null; fetchedAt: number | null }> {
  const env = serverEnv();
  if (!env.LLM_API_KEY) return { models: [], error: "No API key is set (LLM_API_KEY).", fetchedAt: null };
  if (!refresh && cache && Date.now() - cache.at < TTL_MS) return { models: cache.models, error: cache.error, fetchedAt: cache.at };
  const { url, anthropic } = modelsUrl();
  let models: ModelInfo[] = [];
  let error: string | null = null;
  try {
    const res = await fetch(url, {
      headers: anthropic ? { "x-api-key": env.LLM_API_KEY, "anthropic-version": "2023-06-01" } : { authorization: `Bearer ${env.LLM_API_KEY}` },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!res.ok) error = `The model list could not be loaded (HTTP ${res.status}).`;
    else models = parseModelList(await res.json());
    if (!error && models.length === 0) error = "The provider returned no chat models.";
  } catch {
    error = "The model list could not be loaded (no response).";
  }
  // Keep the last good list if a refresh fails.
  if (error && cache?.models.length) models = cache.models;
  cache = { at: Date.now(), models, error };
  return { models, error, fetchedAt: cache.at };
}

/** What the catalogue knows about one model (null when unknown or not loaded yet). */
export async function modelInfo(id: string): Promise<ModelInfo | null> {
  if (!serverEnv().LLM_API_KEY) return null;
  const { models } = await listModels();
  return findModel(models, id) ?? null;
}

/** Tests only. */
export function resetModelCache() {
  cache = null;
}
