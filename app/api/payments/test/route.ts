import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { completeTestPayment, RepaymentError } from "@/lib/repayments/server";

const schema = z.object({ orderId: z.string().regex(/^test_order_[0-9a-f]{32}$/), outcome: z.enum(["success", "failure"]) });

/** The built-in test payment provider (used when Razorpay keys are not set). No real money moves. */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    return NextResponse.json(await completeTestPayment(user.id, parsed.data.orderId, parsed.data.outcome));
  } catch (err) {
    if (err instanceof RepaymentError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Could not complete the payment." }, { status: 500 });
  }
}
