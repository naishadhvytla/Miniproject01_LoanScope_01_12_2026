import type { Metadata } from "next";
import { AiSettingsForm, type CatalogueModel } from "@/components/admin/ai-settings-form";
import { modelFamily } from "@/lib/ai/catalogue";
import { currentModel, llmConfigured } from "@/lib/ai/llm";
import { listModels, llmBaseUrl } from "@/lib/ai/models";
import { envFallbacks, getAiSettings } from "@/lib/ai/settings";
import { AI_PURPOSES } from "@/lib/ai/settings-schema";
import { requireStaff } from "@/lib/auth/staff";

export const metadata: Metadata = { title: "AI models" };
export const dynamic = "force-dynamic";

export default async function AiModelsPage() {
  await requireStaff("/admin/ai", { adminOnly: true });
  const [settings, catalogue] = await Promise.all([getAiSettings(), listModels()]);
  const base = llmBaseUrl();
  const models: CatalogueModel[] = catalogue.models.map((m) => ({
    id: m.id,
    name: m.name,
    family: modelFamily(m),
    tools: m.tools,
    reasoning: m.reasoning,
    contextWindow: m.contextWindow,
    maxOutput: m.maxOutput,
  }));

  return (
    <div className="grid grid-cols-1 gap-8">
      <div>
        <h1 className="text-2xl font-semibold">AI models</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Choose which language model each feature uses. Any chat model your API key can reach works: Claude, GPT and others through the same key. If a model fails, the backups
          are tried in order. Changes apply within 30 seconds, with no redeploy.
        </p>
      </div>

      <dl className="grid gap-3 sm:grid-cols-3">
        <Info label="API key" value={llmConfigured() ? "Set" : "Not set (LLM_API_KEY)"} />
        <Info label="Gateway" value={base ? new URL(base).host : "Provider's own API"} />
        <Info label="Environment default" value={currentModel()} mono />
      </dl>

      <AiSettingsForm
        settings={settings}
        models={models}
        purposes={AI_PURPOSES}
        envModel={currentModel()}
        envFallbacks={envFallbacks()}
        catalogueError={catalogue.error}
        fetchedAt={catalogue.fetchedAt}
        configured={llmConfigured()}
      />
    </div>
  );
}

function Info({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={mono ? "mt-1 font-mono text-sm" : "mt-1 font-medium"}>{value}</dd>
    </div>
  );
}
