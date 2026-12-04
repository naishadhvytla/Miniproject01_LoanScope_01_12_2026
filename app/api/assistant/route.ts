import { NextResponse, type NextRequest } from "next/server";
import { userContext } from "@/lib/ai/context";
import { chatSchema, maskPii, systemPrompt, type KnowledgeSnippet } from "@/lib/ai/guardrails";
import { agent, llmConfigured } from "@/lib/ai/llm";
import { runTool, toolsFor, type ToolContext } from "@/lib/ai/tools";
import { getCurrentUser } from "@/lib/auth/session";
import { sql, sqlOne } from "@/lib/db";
import { searchKb } from "@/lib/kb/search";
import { rateLimited } from "@/lib/rate-limit";

export const maxDuration = 120;

const REFUSAL = "Sorry, I can't help with that. Ask me about loans, EMIs or credit scores.";

/**
 * Streaming chat (PRD §11) on any configured model. The response is
 * newline-delimited JSON events: {"t":"session"|"model"|"tool"|"text"|"sources"|"error","v":...}.
 */
export async function POST(request: NextRequest) {
  if (!llmConfigured()) return NextResponse.json({ error: "The assistant is not configured yet." }, { status: 503 });
  const parsed = chatSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid message." }, { status: 400 });

  const user = await getCurrentUser();
  const key = user?.id ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anon";
  if (rateLimited(`assistant:${key}`, 20, 60_000)) return NextResponse.json({ error: "You're sending messages too fast. Please wait a minute." }, { status: 429 });

  const messages = parsed.data.messages.map((m) => ({ role: m.role, content: maskPii(m.content) }));
  const question = messages.at(-1)!.content;

  // Saved conversation (signed-in users only; never someone else's).
  let sessionId: string | null = null;
  if (user) {
    const existing = parsed.data.sessionId
      ? await sqlOne<{ id: string }>("select id from public.chat_sessions where id = $1 and user_id = $2", [parsed.data.sessionId, user.id])
      : null;
    sessionId =
      existing?.id ??
      (await sqlOne<{ id: string }>("insert into public.chat_sessions (user_id, title, language) values ($1, $2, $3) returning id", [user.id, question.slice(0, 80), parsed.data.language]))!.id;
    await sql("insert into public.chat_messages (session_id, user_id, role, content) values ($1, $2, 'user', $3)", [sessionId, user.id, question]);
  }

  const [context, hits] = await Promise.all([user ? userContext(user.id) : Promise.resolve(null), searchKb(question, 4).catch(() => [])]);
  const ctx: ToolContext = { userId: user?.id ?? null, conversation: messages, sources: hits.map((h) => ({ title: h.title, url: h.url })) };
  const knowledge: KnowledgeSnippet[] = hits.map((h, i) => ({ n: i + 1, title: h.title, text: h.content }));
  const toolsUsed: string[] = [];

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (t: string, v: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify({ t, v })}\n`));
      if (sessionId) send("session", sessionId);
      let reply = "";
      try {
        for await (const event of agent({
          system: systemPrompt(parsed.data.language, context, knowledge, Boolean(user)),
          messages,
          maxTokens: 1024,
          purpose: "assistant",
          requestedModel: parsed.data.model ?? null,
          tools: toolsFor(Boolean(user)),
          execute: (name, input) => runTool(name, input, ctx),
        })) {
          if (event.type === "text") {
            reply += event.text;
            send("text", event.text);
          } else if (event.type === "tool") {
            toolsUsed.push(event.name);
            send("tool", event.name);
          } else if (event.type === "model") {
            send("model", event.model);
          } else if (event.type === "refusal") {
            reply += `\n\n${REFUSAL}`;
            send("text", `\n\n${REFUSAL}`);
          }
        }
        // Only list the sources the answer actually cites.
        const cited = ctx.sources.map((s, i) => ({ n: i + 1, ...s })).filter((s) => reply.includes(`[${s.n}]`));
        if (cited.length) send("sources", cited);
        if (sessionId && user && reply.trim()) {
          await sql("insert into public.chat_messages (session_id, user_id, role, content, tool_calls, sources) values ($1, $2, 'assistant', $3, $4, $5)", [
            sessionId, user.id, maskPii(reply), JSON.stringify(toolsUsed), JSON.stringify(cited),
          ]);
          await sql("update public.chat_sessions set updated_at = now() where id = $1", [sessionId]);
        }
      } catch (err) {
        console.error("assistant_failed", err instanceof Error ? err.message.slice(0, 200) : "error");
        send("error", "Sorry, the assistant is unavailable right now. Please try again in a minute.");
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}
