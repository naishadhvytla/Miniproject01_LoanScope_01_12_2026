import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { sqlOne } from "@/lib/db";
import { serverEnv } from "@/lib/env.server";
import { verifyCheckout } from "@/lib/payments/razorpay";
import { applyPayment, RepaymentError } from "@/lib/repayments/server";

const schema = z.object({
  razorpay_order_id: z.string().min(5).max(64),
  razorpay_payment_id: z.string().min(5).max(64),
  razorpay_signature: z.string().regex(/^[0-9a-f]{64}$/i),
});

/** Razorpay Checkout success: verify the signature before marking the EMI paid. */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid payment details." }, { status: 400 });
  const secret = serverEnv().RAZORPAY_KEY_SECRET;
  if (!secret) return NextResponse.json({ error: "Payments are not configured." }, { status: 503 });
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = parsed.data;
  if (!verifyCheckout(orderId, paymentId, signature, secret)) return NextResponse.json({ error: "Payment could not be verified." }, { status: 400 });
  const owner = await sqlOne<{ user_id: string }>("select user_id from public.payments where order_id = $1", [orderId]);
  if (!owner || owner.user_id !== user.id) return NextResponse.json({ error: "Payment not found." }, { status: 404 });
  try {
    return NextResponse.json(await applyPayment({ orderId, paymentId, verifiedBy: "signature" }));
  } catch (err) {
    if (err instanceof RepaymentError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Could not record the payment." }, { status: 500 });
  }
}
