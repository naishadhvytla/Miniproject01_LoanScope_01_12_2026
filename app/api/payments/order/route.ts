import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { rateLimited } from "@/lib/rate-limit";
import { createPaymentOrder, RepaymentError } from "@/lib/repayments/server";

const schema = z.object({ applicationId: z.uuid() });

/** Start paying the next EMI of one of my loans. */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  if (rateLimited(`pay:${user.id}`, 10, 60_000)) return NextResponse.json({ error: "Too many attempts. Please wait a minute." }, { status: 429 });
  try {
    return NextResponse.json(await createPaymentOrder(user.id, parsed.data.applicationId));
  } catch (err) {
    if (err instanceof RepaymentError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("payment_order_failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not start the payment. Please try again." }, { status: 502 });
  }
}
