"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { baseModelId } from "@/lib/ai/catalogue";
import type { AiPurpose, AiSettings } from "@/lib/ai/settings-schema";

export type CatalogueModel = {
  id: string;
  name: string;
  family: string;
  tools: boolean;
  reasoning: boolean;
  contextWindow: number | null;
  maxOutput: number | null;
};

type Props = {
  settings: AiSettings;
  models: CatalogueModel[];
  purposes: Record<AiPurpose, string>;
  envModel: string;
  envFallbacks: string[];
  catalogueError: string | null;
  fetchedAt: number | null;
  configured: boolean;
};

type TestResult = { ok: boolean; ms?: number; reply?: string; error?: string };
const BACKUP_SLOTS = 3;
const tokens = (n: number | null) => (n == null ? "—" : n >= 1_000_000 ? `${n / 1_000_000}M` : `${Math.round(n / 1000)}K`);

/** Admin → AI models: pick models per feature, backups and the assistant picker; test any model. */
export function AiSettingsForm({ settings, models, purposes, envModel, envFallbacks, catalogueError, fetchedAt, configured }: Props) {
  const router = useRouter();
  const [defaultModel, setDefaultModel] = useState(settings.defaultModel ?? "");
  const [purposeModels, setPurposeModels] = useState<Record<string, string>>(
    Object.fromEntries(Object.keys(purposes).map((k) => [k, settings.purposeModels[k as AiPurpose] ?? ""])),
  );
  const [backups, setBackups] = useState<string[]>(Array.from({ length: BACKUP_SLOTS }, (_, i) => settings.fallbackModels[i] ?? ""));
  const [choices, setChoices] = useState<string[]>(settings.assistantChoices);
  const [choicesText, setChoicesText] = useState(settings.assistantChoices.join(", "));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [tests, setTests] = useState<Record<string, TestResult | "running">>({});
  const [refreshing, setRefreshing] = useState(false);

  const known = useMemo(() => new Set(models.map((m) => baseModelId(m.id))), [models]);
  const families = useMemo(() => [...new Set(models.map((m) => m.family))], [models]);
  const chosen = [defaultModel, ...Object.values(purposeModels), ...backups, ...choices].map((m) => m.trim()).filter(Boolean);
  const unknown = models.length ? [...new Set(chosen.filter((m) => !known.has(baseModelId(m))))] : [];

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    const assistantChoices = models.length ? choices : choicesText.split(",").map((s) => s.trim()).filter(Boolean);
    const res = await fetch("/api/admin/ai", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        defaultModel: defaultModel.trim() || null,
        purposeModels: Object.fromEntries(Object.entries(purposeModels).map(([k, v]) => [k, v.trim() || null])),
        fallbackModels: [...new Set(backups.map((b) => b.trim()).filter(Boolean))],
        assistantChoices,
      }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!res?.ok) {
      setNotice({ tone: "error", text: body?.error ?? "Could not save. Try again." });
      return;
    }
    setNotice({ tone: "success", text: "AI settings saved. They apply within 30 seconds." });
    router.refresh();
  }

  async function test(model: string) {
    if (!model.trim()) return;
    setTests((t) => ({ ...t, [model]: "running" }));
    const res = await fetch("/api/admin/ai/test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model }) }).catch(() => null);
    const body = ((await res?.json().catch(() => null)) ?? {}) as TestResult & { error?: string };
    setTests((t) => ({ ...t, [model]: res?.ok ? body : { ok: false, error: body.error ?? "Test failed." } }));
  }

  async function refresh() {
    setRefreshing(true);
    await fetch("/api/admin/ai/models", { method: "POST" }).catch(() => null);
    setRefreshing(false);
    router.refresh();
  }

  const modelInput = (id: string, value: string, onChange: (v: string) => void, placeholder: string) => (
    <div className="flex flex-wrap gap-2">
      <Input id={id} list="ai-model-list" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="min-w-0 flex-1 font-mono text-sm" autoComplete="off" spellCheck={false} />
      <Button type="button" variant="secondary" size="sm" className="h-11" onClick={() => test(value.trim() || placeholder)} disabled={!configured} aria-label={`Test ${value.trim() || placeholder}`}>
        Test
      </Button>
      <TestLine result={tests[value.trim() || placeholder]} />
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-10">
      <datalist id="ai-model-list">
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </datalist>

      {!configured && (
        <Alert tone="warning" title="No API key">
          Set <code>LLM_API_KEY</code> (and <code>LLM_BASE_URL</code> for a gateway such as ScaleMax) on the web service. You can still save model choices now.
        </Alert>
      )}
      {configured && catalogueError && (
        <Alert tone="warning" title="Model list unavailable">
          {catalogueError} You can still type any model id your key supports.
        </Alert>
      )}

      <form onSubmit={save} className="grid gap-8">
        <section aria-labelledby="ai-default" className="grid gap-4">
          <h2 id="ai-default" className="text-lg font-semibold">Default model</h2>
          <Field id="ai-default-model" label="Default model" hint={`Used by every feature without its own model. Empty = ${envModel} (LLM_MODEL).`}>
            {modelInput("ai-default-model", defaultModel, setDefaultModel, envModel)}
          </Field>
        </section>

        <section aria-labelledby="ai-purposes" className="grid gap-4">
          <h2 id="ai-purposes" className="text-lg font-semibold">Model per feature</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {(Object.entries(purposes) as [AiPurpose, string][]).map(([key, label]) => (
              <Field key={key} id={`ai-purpose-${key}`} label={label} optional>
                {modelInput(`ai-purpose-${key}`, purposeModels[key] ?? "", (v) => setPurposeModels((p) => ({ ...p, [key]: v })), defaultModel.trim() || envModel)}
              </Field>
            ))}
          </div>
        </section>

        <section aria-labelledby="ai-backups" className="grid gap-4">
          <div>
            <h2 id="ai-backups" className="text-lg font-semibold">Backup models</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Tried in order when the chosen model is down, overloaded or removed.
              {envFallbacks.length > 0 && ` Empty = ${envFallbacks.join(", ")} (LLM_FALLBACK_MODELS).`}
            </p>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            {backups.map((b, i) => (
              <Field key={i} id={`ai-backup-${i}`} label={`Backup model ${i + 1}`} optional>
                <Input
                  id={`ai-backup-${i}`}
                  list="ai-model-list"
                  value={b}
                  onChange={(e) => setBackups((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
                  className="font-mono text-sm"
                  autoComplete="off"
                  spellCheck={false}
                />
              </Field>
            ))}
          </div>
        </section>

        <section aria-labelledby="ai-picker" className="grid gap-4">
          <div>
            <h2 id="ai-picker" className="text-lg font-semibold">Assistant model picker</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Models customers can choose in the LoanScope Assistant. Leave all unticked to hide the picker. Models with tools can look up the customer&apos;s own data.
            </p>
          </div>
          {models.length ? (
            <div className="grid gap-4">
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setChoices(models.filter((m) => m.tools).map((m) => m.id))}>
                  Tick all with tools
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setChoices([])}>
                  Untick all
                </Button>
              </div>
              {families.map((family) => (
                <fieldset key={family} className="rounded-lg border border-line p-3">
                  <legend className="px-1 text-sm font-medium">{family}</legend>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {models
                      .filter((m) => m.family === family)
                      .map((m) => (
                        <label key={m.id} className="flex items-start gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="mt-1 size-4 accent-[var(--primary)]"
                            checked={choices.some((c) => baseModelId(c) === baseModelId(m.id))}
                            onChange={(e) => setChoices((c) => (e.target.checked ? [...c, m.id] : c.filter((x) => baseModelId(x) !== baseModelId(m.id))))}
                          />
                          <span>
                            {m.name}
                            <span className="block font-mono text-xs text-muted-foreground">{m.id}</span>
                          </span>
                        </label>
                      ))}
                  </div>
                </fieldset>
              ))}
            </div>
          ) : (
            <Field id="ai-choices" label="Assistant model choices" hint="Model ids separated by commas." optional>
              <Input id="ai-choices" value={choicesText} onChange={(e) => setChoicesText(e.target.value)} className="font-mono text-sm" autoComplete="off" spellCheck={false} />
            </Field>
          )}
        </section>

        {unknown.length > 0 && (
          <Alert tone="warning" title="Not in your key's model list">
            <span className="font-mono">{unknown.join(", ")}</span>. They will be tried, but may fail. Use Test to check.
          </Alert>
        )}
        {notice && (
          <Alert tone={notice.tone} className="max-w-2xl">
            <span role="status">{notice.text}</span>
          </Alert>
        )}
        <div>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save AI settings"}
          </Button>
        </div>
      </form>

      <section aria-labelledby="ai-catalogue" className="grid gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="ai-catalogue" className="text-lg font-semibold">Models your key can use</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {models.length} chat models
              {fetchedAt ? `, loaded ${new Date(fetchedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST` : ""}. Image, video and
              embedding models are not listed.
            </p>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={refresh} disabled={refreshing || !configured}>
            {refreshing ? "Reloading…" : "Reload model list"}
          </Button>
        </div>
        {models.length > 0 && (
          <div className="relative overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[46rem] text-sm">
              <caption className="sr-only">Chat models available to the API key</caption>
              <thead className="bg-rail text-left">
                <tr>
                  <th scope="col" className="p-3">Model</th>
                  <th scope="col" className="p-3">Family</th>
                  <th scope="col" className="p-3">Tools</th>
                  <th scope="col" className="p-3">Reasoning</th>
                  <th scope="col" className="p-3 text-right">Context</th>
                  <th scope="col" className="p-3 text-right">Max output</th>
                  <th scope="col" className="p-3">Test</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m) => (
                  <tr key={m.id} className="border-t border-line align-top">
                    <th scope="row" className="p-3 text-left font-normal">
                      <span className="font-medium">{m.name}</span>
                      <span className="block font-mono text-xs text-muted-foreground">{m.id}</span>
                    </th>
                    <td className="p-3">{m.family}</td>
                    <td className="p-3">{m.tools ? "Yes" : "No"}</td>
                    <td className="p-3">{m.reasoning ? "Yes" : "No"}</td>
                    <td className="p-3 text-right tabular-nums">{tokens(m.contextWindow)}</td>
                    <td className="p-3 text-right tabular-nums">{tokens(m.maxOutput)}</td>
                    <td className="p-3">
                      <Button type="button" variant="ghost" size="sm" onClick={() => test(m.id)} aria-label={`Test ${m.id}`}>
                        Test
                      </Button>
                      <TestLine result={tests[m.id]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function TestLine({ result }: { result: TestResult | "running" | undefined }) {
  if (!result) return null;
  return (
    <p className="basis-full text-xs" role="status">
      {result === "running" ? (
        <span className="text-muted-foreground">Testing…</span>
      ) : result.ok ? (
        <span className="text-success">
          Works ({((result.ms ?? 0) / 1000).toFixed(1)} s): <span className="text-foreground">{result.reply}</span>
        </span>
      ) : (
        <span className="text-danger">{result.error ?? "Failed."}</span>
      )}
    </p>
  );
}
