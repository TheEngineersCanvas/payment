/// <reference types="node" />

"use server";

import { createPaymentClient, Money, PaymentReference, RecurringCadence } from "@TheEngineersCanvas/payment";

const client = createPaymentClient({
  providers: {
    bachs: {
      secretKey: process.env.BACHS_SECRET_KEY!,
      webhookSecret: process.env.BACHS_WEBHOOK_SECRET!,
    },
  },
  defaultProvider: "bachs",
});

interface CheckoutResult {
  authorizationUrl?: string;
  error?: string;
}

const APP_URL = process.env.APP_URL ?? "https://your-app.com";

/** One-off payment: charge a raw amount through the hosted checkout. */
export async function startOneTimeCheckout(orderId: string, email: string): Promise<CheckoutResult> {
  const result = await client.payments.initialize({
    amount: Money({ amount: 7500000, currency: "NGN" }),          // ₦75,000.00 (minor units)
    reference: PaymentReference(`order_${orderId}`),              // unique per business operation
    customer: { kind: "new", email },
    callbackUrl: `${APP_URL}/billing/success`,
    idempotencyKey: `checkout_order_${orderId}`,                  // safe to retry this call
  });

  if (!result.ok) return { error: result.error.message };
  return { authorizationUrl: result.value.authorizationUrl };
}

/**
 * Subscription checkout: requires a catalog cart, so create the product once
 * (dashboard or `client.products.create`) and pass its id here.
 *
 * A cart checkout is priced by Bachs, so no `amount` is sent — the total is
 * only known once the payment exists (verify/fetch or the webhook payload).
 */
export async function startSubscriptionCheckout(
  productId: string,
  customerId: string,
): Promise<CheckoutResult> {
  const result = await client.payments.initialize({
    reference: PaymentReference(`sub_${customerId}_${Date.now()}`),
    customer: { kind: "existing", providerCustomerId: customerId },
    products: [{ productId, quantity: 1 }],
    callbackUrl: `${APP_URL}/billing/success`,
  });

  if (!result.ok) return { error: result.error.message };
  return { authorizationUrl: result.value.authorizationUrl };
}

/** Convenience for a plan page: create a monthly product with a 14-day trial. */
export async function ensureMonthlyProduct(name: string): Promise<{ productId?: string; error?: string }> {
  const result = await client.products.create({
    name,
    price: { priceType: "fixed", currency: "USD", amount: Money({ amount: 2900, currency: "USD" }) },
    billingCycle: RecurringCadence({ interval: "month", frequency: 1 }),
    trialPeriod: RecurringCadence({ interval: "day", frequency: 14 }),
  });

  if (!result.ok) return { error: result.error.message };
  return { productId: result.value.id };
}
