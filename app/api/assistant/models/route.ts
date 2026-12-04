import { NextResponse } from "next/server";
import { findModel, modelFamily } from "@/lib/ai/catalogue";
import { llmConfigured } from "@/lib/ai/llm";
import { listModels } from "@/lib/ai/models";
import { assistantModels } from "@/lib/ai/settings";

export const dynamic = "force-dynamic";

/** The assistant's model and the other models an admin lets customers pick (names only, no settings). */
export async function GET() {
  if (!llmConfigured()) return NextResponse.json({ defaultModel: null, choices: [] }, { headers: { "cache-control": "no-store" } });
  const { defaultModel, choices } = await assistantModels();
  const { models } = choices.length ? await listModels() : { models: [] };
  const named = (id: string) => {
    const info = findModel(models, id);
    return { id, name: info?.name ?? id, family: modelFamily({ id, provider: info?.provider ?? null }) };
  };
  return NextResponse.json({ defaultModel: named(defaultModel), choices: choices.map(named) }, { headers: { "cache-control": "no-store" } });
}
