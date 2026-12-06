/// <reference types="node" />

import { createPaymentClient, PaymentReference } from "@theengineerscanvas/payment";

const client = createPaymentClient({
  providers: {
    bachs: {
      secretKey: process.env.BACHS_SECRET_KEY!,
      webhookSecret: process.env.BACHS_WEBHOOK_SECRET!,
    },
  },
  defaultProvider: "bachs",
});

/**
 * Landing page after checkout.
 *
 * Bachs appends `?checkout_id=chk_...` to the success URL, and `verify()` takes
 * a checkout id or a payment id for Bachs (it has no lookup-by-reference — pass
 * one of those ids, not your own reference).
 *
 * This page is a receipt view. Access and fulfilment must come from the webhook:
 * a customer can close the tab here, or the webhook can arrive a moment later.
 *
 * Next.js 15: `searchParams` is a Promise. On Next 14 it is a plain object.
 */
export default async function CheckoutSuccessPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ checkout_id?: string }>;
}) {
  const { checkout_id: checkoutId } = await searchParams;

  if (!checkoutId) {
    return <main><h1>Missing checkout id</h1></main>;
  }

  const result = await client.payments.verify(PaymentReference(checkoutId));

  if (!result.ok) {
    return (
      <main>
        <h1>We could not confirm this payment</h1>
        <p>{result.error.message}</p>
      </main>
    );
  }

  const payment = result.value;

  return (
    <main>
      <h1>Payment {payment.status.kind}</h1>
      <p>Reference: {payment.reference}</p>
      <p>Payment id: {payment.id ?? "pending"}</p>
      {payment.status.kind === "success" && (
        <p>
          Received {(payment.amount.amount / 100).toFixed(2)} {payment.amount.currency}.
          Your account updates as soon as the webhook is processed.
        </p>
      )}
      {payment.status.kind === "pending" && <p>We are waiting for the provider to confirm.</p>}
      {payment.status.kind === "failed" && <p>Reason: {payment.failureReason}</p>}
    </main>
  );
}
