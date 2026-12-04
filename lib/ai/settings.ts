import "server-only";
import { sql, sqlOne } from "@/lib/db";
import { serverEnv } from "@/lib/env.server";
import { aiSettingsSchema, DEFAULT_AI_SETTINGS, modelChain, parseFallbackList, assistantPicker, type AiPurpose, type AiSettings } from "./settings-schema";

const KEY = "ai";
const TTL_MS = 30_000;
let cache: { at: number; value: AiSettings } | null = null;

/** Admin-chosen AI settings (Admin → AI models), cached for 30 seconds. */
export async function getAiSettings(): Promise<AiSettings> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  let value = DEFAULT_AI_SETTINGS;
  try {
    const row = await sqlOne<{ value: unknown }>("select value from public.app_settings where key = $1", [KEY]);
    const parsed = aiSettingsSchema.safeParse(row?.value ?? {});
    if (parsed.success) value = parsed.data;
  } catch {
    // Table missing or database down: fall back to the environment.
  }
  cache = { at: Date.now(), value };
  return value;
}

export async function saveAiSettings(value: AiSettings, actorId: string): Promise<void> {
  await sql(
    `insert into public.app_settings (key, value, updated_by, updated_at) values ($1, $2, $3, now())
     on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
    [KEY, JSON.stringify(value), actorId],
  );
  cache = { at: Date.now(), value };
}

export function envFallbacks(): string[] {
  return parseFallbackList(process.env.LLM_FALLBACK_MODELS);
}

/** Models to try for a feature, best first. */
export async function modelsFor(purpose: AiPurpose, requested?: string | null): Promise<string[]> {
  return modelChain(await getAiSettings(), serverEnv().LLM_MODEL, envFallbacks(), purpose, requested);
}

export async function assistantModels() {
  return assistantPicker(await getAiSettings(), serverEnv().LLM_MODEL);
}
