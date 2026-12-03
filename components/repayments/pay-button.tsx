"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatINR } from "@/lib/format/inr";

type Order = { provider: "razorpay" | "mock"; orderId: string; amount: number; monthNo: number; keyId: string | null };
type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayCtor = new (options: Record<string, unknown>) => { open: () => void; on: (event: string, cb: () => void) => void };

function loadCheckout(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("Checkout did not load")));
    s.onerror = () => reject(new Error("Checkout did not load"));
    document.body.appendChild(s);
  });
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
  return data;
}

/**
 * Pay the next EMI: Razorpay Checkout in test mode when configured (the
 * server verifies the signature, and the webhook confirms it again), or the
 * built-in test provider. No real money moves in either case.
 */
export function PayEmiButton({ applicationId, amount, monthNo }: { applicationId: string; amount: number; monthNo: number }) {
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const o = await post<Order>("/api/payments/order", { applicationId });
      if (o.provider === "razorpay" && o.keyId) {
        const Razorpay = await loadCheckout();
        const rzp = new Razorpay({
          key: o.keyId,
          order_id: o.orderId,
          amount: Math.round(o.amount * 100),
          currency: "INR",
          name: "LoanScope",
          description: `EMI ${o.monthNo} (test mode)`,
          handler: async (response: RazorpayResponse) => {
            try {
              await post("/api/payments/verify", response);
              setDone(`EMI ${o.monthNo} paid.`);
              router.refresh();
            } catch (err) {
              setError(err instanceof Error ? err.message : "Payment could not be verified.");
            }
          },
          modal: { ondismiss: () => setBusy(false) },
        });
        rzp.on("payment.failed", () => setError("The payment failed. No money was taken; please try again."));
        rzp.open();
      } else {
        setOrder(o);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the payment.");
    } finally {
      setBusy(false);
    }
  }

  async function finishTest(outcome: "success" | "failure") {
    if (!order) return;
    setBusy(true);
    setError(null);
    try {
      await post("/api/payments/test", { orderId: order.orderId, outcome });
      setOrder(null);
      if (outcome === "success") {
        setDone(`EMI ${order.monthNo} paid.`);
        router.refresh();
      } else {
        setError("The test payment failed. No money was taken; you can try again.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete the payment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3">
      {!order ? (
        <Button onClick={start} disabled={busy}>
          {busy ? "Starting…" : `Pay EMI ${monthNo}: ${formatINR(amount, { paise: amount % 1 !== 0 })}`}
        </Button>
      ) : (
        <div role="dialog" aria-label="Test payment" className="grid gap-3 rounded-xl border border-line bg-rail p-4">
          <p className="text-sm">
            <strong>Test payment</strong>: {formatINR(order.amount, { paise: order.amount % 1 !== 0 })} for EMI {order.monthNo}. This is the built-in test
            provider; no real money moves.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => finishTest("success")} disabled={busy}>
              Complete test payment
            </Button>
            <Button size="sm" variant="secondary" onClick={() => finishTest("failure")} disabled={busy}>
              Simulate a failed payment
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOrder(null)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {done && <Alert tone="success">{done}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
