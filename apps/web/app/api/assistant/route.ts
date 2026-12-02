import Anthropic from "@anthropic-ai/sdk";
import { NextResponse, type NextRequest } from "next/server";
import { userContext } from "@/lib/ai/context";
import { chatSchema, isHaikuModel, maskPii, systemPrompt } from "@/lib/ai/guardrails";
import { serverEnv } from "@/lib/env.server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Simple per-instance limit: 20 messages per minute per user or IP.
const hits = new Map<string, number[]>();
function rateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > 20;
}

/** Streaming chat with Claude Haiku (PRD §9). Returns plain text chunks. */
export async function POST(request: NextRequest) {
  const env = serverEnv();
  if (!env.LLM_API_KEY) return NextResponse.json({ error: "The assistant is not configured yet." }, { status: 503 });
  if (!isHaikuModel(env.LLM_MODEL)) return NextResponse.json({ error: "The assistant only runs on Claude Haiku." }, { status: 503 });

  const parsed = chatSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid message." }, { status: 400 });

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  const key = auth.user?.id ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anon";
  if (rateLimited(key)) return NextResponse.json({ error: "You're sending messages too fast. Please wait a minute." }, { status: 429 });

  const context = auth.user ? await userContext(auth.user.id) : null;
  const client = new Anthropic({ apiKey: env.LLM_API_KEY, baseURL: env.LLM_BASE_URL, maxRetries: 2, timeout: 60_000 });
  const messages = parsed.data.messages.map((m) => ({ role: m.role, content: maskPii(m.content) }));

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const stream = client.messages.stream({
          model: env.LLM_MODEL,
          max_tokens: 1024,
          output_config: { effort: "low" },
          system: systemPrompt(parsed.data.language, context),
          messages,
        });
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") controller.enqueue(encoder.encode("\n\nSorry, I can't help with that. Ask me about loans, EMIs or credit scores."));
        if (final.stop_reason === "max_tokens") controller.enqueue(encoder.encode("…"));
      } catch (err) {
        console.error("assistant_failed", err instanceof Anthropic.APIError ? err.status : err instanceof Error ? err.name : "error");
        controller.enqueue(encoder.encode("Sorry, the assistant is unavailable right now. Please try again in a minute."));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
