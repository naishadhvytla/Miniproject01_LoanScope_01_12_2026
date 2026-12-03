import { describe, expect, it } from "vitest";
import { checkoutSignature, verifyCheckout, verifyWebhook, webhookSignature } from "./razorpay";

describe("Razorpay signatures", () => {
  it("accepts a correct checkout signature and rejects a tampered one", () => {
    const sig = checkoutSignature("order_ABC", "pay_123", "secret");
    expect(verifyCheckout("order_ABC", "pay_123", sig, "secret")).toBe(true);
    expect(verifyCheckout("order_ABC", "pay_999", sig, "secret")).toBe(false);
    expect(verifyCheckout("order_ABC", "pay_123", sig, "other")).toBe(false);
    expect(verifyCheckout("order_ABC", "pay_123", "not-hex", "secret")).toBe(false);
  });

  it("verifies webhooks over the exact raw body", () => {
    const body = JSON.stringify({ event: "payment.captured", payload: {} });
    const sig = webhookSignature(body, "whsec");
    expect(verifyWebhook(body, sig, "whsec")).toBe(true);
    expect(verifyWebhook(`${body} `, sig, "whsec")).toBe(false);
  });
});
