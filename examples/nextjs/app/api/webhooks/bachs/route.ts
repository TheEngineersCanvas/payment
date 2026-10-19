/// <reference types="node" />

import { createPaymentClient } from "@TheEngineersCanvas/payment";
import { NextResponse } from "next/server";

// The SDK uses `node:crypto` for HMAC verification, so this route must run on
// the Node runtime — the Edge runtime cannot import it.
export const runtime = "nodejs";
// Webhook bodies are per-request; never let the route be cached or statically
// evaluated.
export const dynamic = "force-dynamic";

const client = createPaymentClient({
  providers: {
    bachs: {
      secretKey: process.env.BACHS_SECRET_KEY!,
      // Bachs signs with the webhook endpoint's `whsec_...` secret — required.
      webhookSecret: process.env.BACHS_WEBHOOK_SECRET!,
    },
  },
  defaultProvider: "bachs",
});

/**
 * Bachs webhook endpoint.
 *
 * Configuration in the Bachs dashboard:
 *   URL: https://your-app.com/api/webhooks/bachs
 *   Events: collection.succeeded, collection.failed, collection.underpaid,
 *           checkout.completed, refund.*, payout.*, customer.subscription.*, invoice.*
 *
 * Fulfilment rules:
 *   - Read the RAW body; parsing and re-serialising changes the bytes and breaks HMAC.
 *   - Fulfil on the event, never on the browser redirect.
 *   - `checkout.completed` and `collection.succeeded` can arrive in any order; fulfil on
 *     whichever lands first, keyed idempotently (event.payload.charge_id / checkout_id).
 *   - Return 2xx within 10 seconds. Return 5xx on your own failure so Bachs retries.
 *   - Bachs disables an endpoint after 72 hours of consecutive failures, so alert on
 *     non-2xx rather than letting a bad deploy disable fulfilment.
 *   - The payload is not the REST payload: use `payload.charge_id` (there is no
 *     `payment_id`), `payload.status` is uppercase, and `payload.settlement_amount`
 *     can be the literal string "None".
 */
export async function POST(request: Request): Promise<NextResponse> {
  const rawBody = await request.text();

  // Every provider header is forwarded; the adapter reads the Bachs signature
  // pair (v2 preferred, legacy accepted) itself.
  const result = await client.webhooks.receive({
    provider: "bachs",
    rawBody,
    headers: Object.fromEntries(request.headers.entries()),
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error.message }, { status: 401 });
  }

  const event = result.value;
  const payload = event.payload as {
    charge_id?: string | null;
    checkout_id?: string | null;
    reference?: string | null;
    subscription_id?: string;
  };

  switch (event.type) {
    case "payment.succeeded":
      // Replace with your own idempotent fulfilment (dedupe on event.id or charge_id).
      console.log("paid", { reference: payload.reference, chargeId: payload.charge_id });
      break;
    case "payment.failed":
      console.log("failed", { reference: payload.reference });
      break;
    case "subscription.created":
      console.log("subscription started", { subscriptionId: payload.subscription_id });
      break;
    case "subscription.canceled":
      console.log("subscription canceled", { subscriptionId: payload.subscription_id });
      break;
    case "refund.succeeded":
      console.log("refund settled", { chargeId: payload.charge_id });
      break;
    default:
      // Unknown or not-yet-modelled events are still delivered with originalType intact.
      console.log("unhandled event", { type: event.type, originalType: event.originalType });
  }

  return NextResponse.json({ received: true });
}
