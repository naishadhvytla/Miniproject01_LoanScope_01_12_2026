import { z } from "zod";
import { MODEL_ID } from "./catalogue";

/** The features that call a language model; each can use its own model. */
export const AI_PURPOSES = {
  assistant: "LoanScope Assistant (chat)",
  reports: "Credit report reading and summaries",
  insights: "Admin portfolio insights",
  coach: "Repayment tips in early warnings",
} as const;
export type AiPurpose = keyof typeof AI_PURPOSES;

const modelId = z.string().trim().regex(MODEL_ID, "Model ids use letters, digits and . _ - : / @ [ ] only (max 100).");
const optionalModel = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), modelId.nullable());

export const aiSettingsSchema = z.object({
  /** Model for every feature without its own choice. null = LLM_MODEL from the environment. */
  defaultModel: optionalModel.default(null),
  /** Per-feature models (null = the default). */
  purposeModels: z
    .object({ assistant: optionalModel, reports: optionalModel, insights: optionalModel, coach: optionalModel })
    .partial()
    .default({}),
  /** Tried in order when the chosen model fails (down, overloaded, removed). */
  fallbackModels: z.array(modelId).max(5, "Up to 5 backup models.").default([]),
  /** Models customers may pick in the assistant. Empty = no picker, the assistant model only. */
  assistantChoices: z.array(modelId).max(20, "Up to 20 models in the assistant picker.").default([]),
});
export type AiSettings = z.infer<typeof aiSettingsSchema>;

export const DEFAULT_AI_SETTINGS: AiSettings = { defaultModel: null, purposeModels: {}, fallbackModels: [], assistantChoices: [] };

const unique = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((x): x is string => Boolean(x)))];

/**
 * The models to try for a feature, in order: the requested model (assistant
 * picker, only if allowed), the feature's model, the default, then the backups.
 */
export function modelChain(s: AiSettings, envModel: string, envFallbacks: string[], purpose: AiPurpose, requested?: string | null): string[] {
  const primary = s.purposeModels[purpose] ?? s.defaultModel ?? envModel;
  const picked = purpose === "assistant" && requested && s.assistantChoices.includes(requested) ? requested : null;
  const backups = s.fallbackModels.length ? s.fallbackModels : envFallbacks;
  return unique([picked, primary, s.defaultModel ?? envModel, ...backups]);
}

/** The assistant picker: the assistant's own model first, then the allowed choices. */
export function assistantPicker(s: AiSettings, envModel: string): { defaultModel: string; choices: string[] } {
  const defaultModel = s.purposeModels.assistant ?? s.defaultModel ?? envModel;
  const choices = s.assistantChoices.length ? unique([defaultModel, ...s.assistantChoices]) : [];
  return { defaultModel, choices };
}

export function parseFallbackList(v: string | undefined): string[] {
  return unique((v ?? "").split(",").map((x) => x.trim())).filter((x) => MODEL_ID.test(x)).slice(0, 5);
}
