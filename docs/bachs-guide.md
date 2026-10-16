# Bachs Integration Guide

How to take payments with Bachs through `@TheEngineersCanvas/payment`. The adapter covers
one-time payments (hosted checkout), refunds, signed webhooks, and payouts. Subscriptions,
products, and customer-portal sessions arrive in v0.1.0-RC11.

## 1. Configure the client

```ts
import { createPaymentClient } from "@TheEngineersCanvas/payment";

const client = createPaymentClient({
  providers: {
    bachs: {
      secretKey: process.env.BACHS_SECRET_KEY!,          // sk_sandbox_... or sk_live_...
      webhookSecret: process.env.BACHS_WEBHOOK_SECRET!,  // whsec_... from the webhook endpoint
    },
  },
  defaultProvider: "bachs",
});
```

`sandbox-api.bachs.io` is selected automatically when the key starts with `sk_sandbox_`;
everything else uses `https://api.bachs.io`. Set `baseUrl` explicitly only to override that.

`webhookSecret` is the **endpoint signing secret** (`whsec_...`), not the API key. Bachs signs
deliveries with it; there is deliberately no fallback, because falling back to the API key
would make every verification fail.

Environment variables (via `createPaymentClient.fromEnv()`):

| SDK variable | Provider-native fallback |
|---|---|
| `TEC_PAYMENT_BACHS_SECRET_KEY` | `BACHS_SECRET_KEY` |
| `TEC_PAYMENT_BACHS_WEBHOOK_SECRET` | `BACHS_WEBHOOK_SECRET` |
| `TEC_PAYMENT_BACHS_BASE_URL` | `BACHS_BASE_URL` |
| `TEC_PAYMENT_BACHS_TIMEOUT_MS` | — |

## 2. Money is minor units on this side of the wire

The SDK never exposes Bachs' decimal strings. `Money({ amount: 2900, currency: "USD" })` is
`$29.00`; the adapter converts on the way out and back with exact arithmetic (never floating
point). XOF/XAF are zero-decimal and handled. Amounts below one major unit are fine
(`{ amount: 5 }` → `"0.05"`).

## 3. Take a payment

```ts
import { Money, PaymentReference } from "@TheEngineersCanvas/payment";

const result = await client.payments.initialize({
  amount: Money({ amount: 7500000, currency: "NGN" }),   // ₦75,000.00
  reference: PaymentReference(`order_${order.id}`),       // your id, unique for good
  customer: { kind: "new", email: user.email, name: user.name },
  callbackUrl: `${process.env.APP_URL}/checkout/success`, // must be publicly reachable
  idempotencyKey: `checkout_${order.id}`,                 // safe to retry
});

if (!result.ok) throw result.error;
const { id, authorizationUrl } = result.value;            // id = checkout id (chk_...)
redirect(authorizationUrl!);
```

Notes that matter:

- **`success_url`/`cancel_url` must be public.** Bachs refuses `localhost` and private
  addresses even in the sandbox — use a tunnel while developing.
- **Fulfil on the webhook, not the redirect.** Bachs appends `?checkout_id=...` to the success
  URL for display purposes only.
- **References are app-owned and unique per account forever** (max 128 characters). Reusing one
  returns `409 CONFLICT`; use `idempotencyKey` for true retries.

### Verify on the return page (optional convenience)

```ts
const checkoutId = searchParams.get("checkout_id");   // e.g. chk_1M2N3o4P5q6R7s8T
const result = await client.payments.verify(PaymentReference(checkoutId));
```

Bachs has no lookup-by-your-reference endpoint anywhere, so Bachs `verify()` accepts a
**checkout id** (`chk_`) or a **payment id** (`ch_`, `pay_`, `chrg_`). Passing your own
reference returns a clear error instead of a confusing 404. After payment, verifying by
checkout id returns the underlying payment (its id is the charge id you will refund later).

## 4. Receive webhooks

```ts
// app/api/webhooks/bachs/route.ts
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const rawBody = await request.text();      // raw bytes — never req.json() first
  const result = await client.webhooks.receive({
    provider: "bachs",
    rawBody,
    signature: request.headers.get("x-bachs-signature-v2") ?? "",
    headers: Object.fromEntries(request.headers.entries()),
  });

  if (!result.ok) return NextResponse.json({ error: result.error.message }, { status: 401 });

  const event = result.value;                 // type, originalType, payload, raw
  switch (event.type) {
    case "payment.succeeded":
      await fulfilOrder(event.payload);       // payload.charge_id, payload.reference, payload.metadata
      break;
    case "refund.succeeded":
      await markRefundSettled(event.payload);
      break;
  }

  return NextResponse.json({ received: true });   // 2xx = accepted; return 5xx to be retried
}
```

Verification details:

- HMAC-SHA256 over `"{timestamp}.{rawBody}"`; the adapter prefers `X-Bachs-Signature-V2`
  (`t=...,v1=...`) and accepts **any** matching `v1=` so secret rotation cannot break you. The
  legacy `X-Bachs-Signature` + `X-Bachs-Timestamp` pair is also verified.
- Deliveries older than 300 seconds are rejected as replays. Configure with
  `providers.bachs.options.webhookToleranceSeconds`.
- Raw body is mandatory; re-serialising JSON changes the bytes and breaks verification.
- Bachs retries failed deliveries (5 tries over ~80 minutes) and may deliver out of order —
  check `event.createdAt` before overwriting state, and dedupe on `event.id` (`evt_...`).

### Normalised event names

| Bachs event | SDK `event.type` |
|---|---|
| `collection.succeeded` | `payment.succeeded` |
| `collection.failed` | `payment.failed` |
| `collection.underpaid` | `payment.underpaid` |
| `checkout.completed` / `checkout.expired` | same name |
| `refund.created` / `refund.paid` / `refund.failed` | `refund.initiated` / `refund.succeeded` / `refund.failed` |
| `payout.created` / `payout.paid` / `payout.failed` | `transfer.initiated` / `transfer.succeeded` / `transfer.failed` |
| `customer.subscription.*`, `invoice.*`, `dispute.*`, `customer.*`, `conversion.*`, `payment_method.saved` | mapped or passed through by name |

Anything unrecognised stays `unknown` with `event.originalType` preserved and the full
envelope in `event.raw`.

## 5. Refunds

```ts
const refund = await client.refunds.create({
  paymentId: "ch_1a2b3c4d5e6f",     // the charge id
  reason: "Customer requested cancellation",
  reference: `refund_${order.id}`,
  idempotencyKey: `refund_${order.id}`,
  // amount: Money({ amount: 250000, currency: "NGN" }),  // omit for a full refund
});

if (refund.ok && refund.value.status.kind === "processing") { /* wait for refund.paid */ }
```

- **Asynchronous.** The result starts `processing`; completion arrives as `refund.paid` /
  `refund.failed`, or by polling `client.refunds.fetch(refundId)`.
- **One refund per charge.** A partial refund forecloses the rest; a *failed* refund releases
  the charge again. The adapter checks `is_refundable` before creating anything.
- Refunds return to the customer's original rail; the SDK reports them in the charge currency.

## 6. Payouts (the transfers API)

```ts
const recipient = await client.transfers.createRecipient({
  name: "Treasury NGN",
  accountNumber: "0123456789",
  bankCode: "058",
  currency: "NGN",
});

const payout = await client.transfers.initiate({
  amount: Money({ amount: 500000, currency: "NGN" }),
  currency: "NGN",
  recipientCode: recipient.value.code,      // pd_...
  reference: "payout-2026-10-15-001",
  idempotencyKey: "payout-2026-10-15-001",
});
```

Bachs calls these **payouts**; the SDK exposes them through `client.transfers` because that is
the same concept as Paystack's transfers. `listBankCodes({ currency })` and
`resolveAccount({ accountNumber, bankCode, currency })` are supported. A new destination starts
in `pending_review` and is only payable once approved in the Bachs dashboard.

## 7. Subscriptions, products, and customers

### Define the catalog

```ts
const product = await client.products.create({
  name: "Pro Plan",
  description: "Monthly access to all Pro features.",
  price: { priceType: "fixed", currency: "USD", amount: Money({ amount: 2900, currency: "USD" }) },
  billingCycle: RecurringCadence({ interval: "month", frequency: 1 }),
  trialPeriod: RecurringCadence({ interval: "day", frequency: 14 }), // optional free period
});
```

- `billingCycle` makes the product recurring and is **immutable**: change the cadence by creating
  a new product, not by updating the old one.
- Pay-what-you-want: `priceType: "custom"` with `presetAmount`, `minimumAmount`,
  `maximumAmount`.
- Local pricing: `currencyOptions: [{ currency: "NGN", amount: Money({ amount: 4500000, currency: "NGN" }) }]`.
  Bachs only charges an option when adaptive pricing is enabled on your account.
- Products page by cursor — pass `page.nextCursor` back as `cursor`. Archived products stop
  selling but keep billing existing subscriptions.

### Start the subscription with a catalog checkout

A recurring checkout needs a catalog cart; ad-hoc pricing can only sell one-off amounts. Pass
`products` (and a customer — Bachs requires one for a recurring checkout):

```ts
const checkout = await client.payments.initialize({
  amount: Money({ amount: 2900, currency: "USD" }), // ignored on the cart path
  reference: PaymentReference(`sub_${user.id}_${Date.now()}`),
  customer: { kind: "existing", providerCustomerId: customerId },
  products: [{ productId: product.value.id }],
  callbackUrl: `${process.env.APP_URL}/billing/success`,
});
```

Completion arrives as `collection.succeeded` plus `customer.subscription.created` and
`invoice.paid`. Fulfil on the webhook.

### Manage subscriptions

```ts
import { isSubscriptionActive } from "@TheEngineersCanvas/payment";

const listed = await client.subscriptions.list({ customerId, status: "active" });
if (listed.ok) {
  const subscription = listed.value.items[0];
  if (subscription && isSubscriptionActive(subscription.status)) {
    // grant access; subscription.status is trialing | active | pastDue | unpaid | canceled | paused
  }
}

// Change plan. Proration defaults to invoice_now; next_cycle and none are also valid.
await client.subscriptions.update(subscriptionId, {
  productId: premiumProductId,
  prorationBehavior: "invoice_now",
});

// Move a trial: a future date extends it, a past or current date ends it and bills now.
await client.subscriptions.update(subscriptionId, { trialEnd: new Date("2026-11-01T00:00:00Z") });

// Cancel at the period end (immediate cancellation is the default when omitted).
await client.subscriptions.cancel(subscriptionId, { atPeriodEnd: true, reason: "too expensive" });
```

`update()` takes **exactly one** intent per call — `productId`, `trialEnd`, `paymentMethodId`, or
`metadata`. Combining them throws `ValidationError`, because Bachs rejects combined intents.
Successful updates and cancellations emit `subscription.updated` / `subscription.canceled` on
`client.events`.

There is no create-subscription call by design: subscriptions start at checkout.

### The customer portal

```ts
const session = await client.customers.createPortalSession(customerId);
if (session.ok) redirect(session.value.url);
```

The URL opens Bachs' hosted portal (subscriptions, invoices, cards, profile — governed by your
portal settings). It is a short-lived **credential**: mint one per request, never log it, never
cache it. A customer whose renewal failed can also update their card there.

### Billing customers

```ts
const customer = await client.customers.create({ email: user.email, name: user.name });
await client.customers.update(customer.value.id, { name: "Ada L" });
const found = await client.customers.list({ search: "ada" });
```

Creating the customer up front lets you pass `{ kind: "existing", providerCustomerId }` to
checkouts and hand them a portal session immediately.

## 8. Known limitations

| Limitation | Why |
|---|---|
| No lookup by your own reference | Bachs exposes no reference filter; use ids from `initialize()`/webhooks |
| One non-failed refund per charge | Bachs product rule |
| Crypto rails (`USDT_TRC20`, …) unsupported | Not ISO 4217; the SDK `Currency` type only carries 3-letter codes |
| Partial refunds use the charge currency | Bachs' settlement currency is not exposed on the payment detail endpoint |
| `success_url` must be public | Bachs refuses localhost/private addresses, sandbox included |
| Product cadence is immutable | Bachs rule — create a new product to change the interval |
| Portal session lifetime is not published | Treat it as very short: mint a fresh session per request |
| Paystack cannot sell catalog checkouts | Product-based checkouts return `UnsupportedProviderError` there |

## 9. Testing

- **Unit/contract:** `bun run test` — the Bachs adapter runs the shared provider contract
  against fixtures in `tests/fixtures/bachs-*.json`.
- **Your app, no network:** `createMockClient()` + `MockHttpClient` from the SDK let you script
  Bachs responses for integration tests.
- **Sandbox:** any card except `4000000000000002` (declined) succeeds; the sandbox checkout page
  has controls to force bank-transfer, mobile-money, and crypto outcomes. Refund outcomes default
  sensibly in sandbox.
