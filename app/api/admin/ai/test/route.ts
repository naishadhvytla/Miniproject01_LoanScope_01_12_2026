import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { staffFromRequest } from "@/lib/admin/server";
import { MODEL_ID } from "@/lib/ai/catalogue";
import { llmConfigured, testModel } from "@/lib/ai/llm";
import { rateLimited } from "@/lib/rate-limit";

export const maxDuration = 60;

/** Admin: send one short prompt to exactly this model and report the result. */
export async function POST(request: NextRequest) {
  const staff = await staffFromRequest({ adminOnly: true });
  if (staff instanceof NextResponse) return staff;
  const parsed = z.object({ model: z.string().trim().regex(MODEL_ID) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid model id." }, { status: 400 });
  if (!llmConfigured()) return NextResponse.json({ error: "The AI is not configured (LLM_API_KEY)." }, { status: 503 });
  if (rateLimited(`ai-test:${staff.id}`, 10, 60_000)) return NextResponse.json({ error: "Too many tests. Wait a minute." }, { status: 429 });
  return NextResponse.json(await testModel(parsed.data.model));
}
