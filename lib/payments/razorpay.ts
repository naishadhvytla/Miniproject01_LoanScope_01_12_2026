import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Razorpay (test mode) helpers. Signatures follow Razorpay's documented
 * scheme: checkout = HMAC-SHA256(order_id + "|" + payment_id, key secret);
 * webhook = HMAC-SHA256(raw body, webhook secret).
 */
function safeEqualHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]+$/i.test(a) || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export function checkoutSignature(orderId: string, paymentId: string, keySecret: string): string {
  return createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex");
}

export function verifyCheckout(orderId: string, paymentId: string, signature: string, keySecret: string): boolean {
  return safeEqualHex(signature, checkoutSignature(orderId, paymentId, keySecret));
}

export function webhookSignature(rawBody: string, webhookSecret: string): string {
  return createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
}

export function verifyWebhook(rawBody: string, signature: string, webhookSecret: string): boolean {
  return safeEqualHex(signature, webhookSignature(rawBody, webhookSecret));
}

/** Create an order (amount in paise). */
export async function createRazorpayOrder(keyId: string, keySecret: string, amountRupees: number, receipt: string) {
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`, "content-type": "application/json" },
    body: JSON.stringify({ amount: Math.round(amountRupees * 100), currency: "INR", receipt: receipt.slice(0, 40) }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Razorpay order failed (${res.status})`);
  return (await res.json()) as { id: string; amount: number; currency: string };
}
