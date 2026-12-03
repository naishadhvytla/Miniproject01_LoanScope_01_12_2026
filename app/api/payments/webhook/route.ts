import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env.server";
import { verifyWebhook } from "@/lib/payments/razorpay";
import { applyPayment, RepaymentError } from "@/lib/repayments/server";

type Event = { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; amount?: number; status?: string } } } };

/**
 * Razorpay webhook (payment.captured). The signature is checked over the raw
 * body; applying a payment is idempotent, so retries are harmless.
 */
export async function POST(request: NextRequest) {
  const secret = serverEnv().RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook not configured." }, { status: 503 });
  const raw = await request.text();
  const signature = request.headers.get("x-razorpay-signature") ?? "";
  if (raw.length > 100_000 || !verifyWebhook(raw, signature, secret)) return NextResponse.json({ error: "Invalid signature." }, { status: 401 });

  let event: Event;
  try {
    event = JSON.parse(raw) as Event;
  } catch {
    return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  }
  const entity = event.payload?.payment?.entity;
  if (event.event !== "payment.captured" || !entity?.order_id || !entity.id) return NextResponse.json({ ignored: true });
  try {
    const result = await applyPayment({ orderId: entity.order_id, paymentId: entity.id, verifiedBy: "webhook", amountPaise: entity.amount, raw: { event: event.event, status: entity.status } });
    return NextResponse.json({ ok: true, alreadyPaid: result.alreadyPaid });
  } catch (err) {
    // Unknown orders are acknowledged so Razorpay stops retrying them.
    if (err instanceof RepaymentError && err.status === 404) return NextResponse.json({ ignored: true });
    if (err instanceof RepaymentError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Could not record the payment." }, { status: 500 });
  }
}
