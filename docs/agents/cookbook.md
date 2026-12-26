# Cookbook: using @theengineerscanvas/payment

Everything an agent needs to use this package correctly, organised by task. Every snippet is
written against the real public API. When a rule matters, it says **why**, because the rules
exist for failure modes that are expensive in production.

## 0. Invariants

Break any of these and the integration is wrong, even if it compiles:

1. **Money is in minor units.** `Money({ amount: 2900, currency: "USD" })` is $29.00. Display
   formatting is the app's job. There are no floats anywhere in the SDK's money path — never
   multiply or divide amounts yourself.
2. **Expected failures return `Result`.** Always branch on `result.ok`. `result.error` is a typed
   `PaymentError` (message is safe to show users, details live in `meta`/`cause`).
3. **Only programmer errors throw.** `ValidationError` (bad input, e.g. a subscription update
   with two intents) and `ConfigurationError` (bad client config) are thrown. Catching them is
   optional; they indicate a bug in the calling code.
4. **Webhooks are the source of truth for fulfilment.** A redirect means "the browser came back",
   not "money moved". Fulfil on `payment.succeeded` (or an equivalent) and nothing else.
5. **Raw body is mandatory for webhook verification.** Read `req.text()` / `arrayBuffer()` first;
   never `JSON.parse` and re-serialise — bytes change and every signature fails.
6. **References and idempotency keys are app-owned.** The SDK never generates a payment
   reference. Make references unique per business operation and pass `idempotencyKey` on
   create/refund/payout calls — but note that **retry safety is provider-dependent**: Bachs
   documents an `Idempotency-Key` header (and per-refund key), Paystack documents none, so a
   retried Paystack write can repeat. Check `client.providers.capabilities(id).supportsIdempotencyKey`,
   and on Paystack reconcile (`payments.fetch`, a refunds lookup) before retrying an uncertain write.
7. **A catalog checkout has no known amount yet.** When you pass `products`, the provider prices the
   cart, so the `Payment` returned by `initialize()` has no `amount`. Read it from `verify()` /
   `fetch()` / `list()` or the webhook payload. `amount` and `products` are mutually exclusive in
   `PaymentRequest`; combining them does not compile.

## 1. Setup

```ts
import { createPaymentClient } from "@theengineerscanvas/payment";

const client = createPaymentClient({
  providers: {
    bachs: {
      secretKey: process.env.BACHS_SECRET_KEY!,          // sk_sandbox_... routes to the sandbox host
      webhookSecret: process.env.BACHS_WEBHOOK_SECRET!,  // whsec_... from the webhook endpoint
    },
    paystack: {
      secretKey: process.env.PAYSTACK_SECRET_KEY!,
      webhookSecret: process.env.PAYSTACK_WEBHOOK_SECRET,
    },
  },
  defaultProvider: "bachs",   // which provider client.payments/refunds/products/... use
  logging: { level: "info" }, // omit for a no-op logger
});
```

- `createPaymentClient.fromEnv()` builds the same thing from environment variables (see the
  README table). Use it when the deployment already has the variables.
- Provider config: `secretKey` (required), `webhookSecret`, `baseUrl` (override), `timeoutMs`,
  `enabled`, `options`, and `allowInsecureBaseUrl` (local stubs only: an `http://` base URL is
  rejected at construction otherwise). Bachs also reads `options.webhookToleranceSeconds` (default 300).
- Client-wide `http.timeoutMs` / `http.baseUrl` are fallbacks; a provider's own value wins.
  `retry.maxRetries` (default 1) and `retry.delayMs` (default 500 ms + jitter) apply to `GET`/`HEAD`
  only — mutating calls are never retried automatically. Invalid values throw `ConfigurationError`
  instead of being ignored.
- **Bachs secret keys must match the host.** `sk_sandbox_` → `sandbox-api.bachs.io`,
  `sk_live_` → `api.bachs.io`; the adapter picks the host from the key unless `baseUrl` is set.
- For tests, `createMockClient()` returns `{ client, http }` with no network (section 12).

## 2. Payments

### 2.1 Take a one-off payment (hosted checkout)

```ts
const result = await client.payments.initialize({
  amount: Money({ amount: 7500000, currency: "NGN" }),   // ₦75,000.00
  reference: PaymentReference(`order_${order.id}`),       // unique per account, forever
  customer: { kind: "new", email: user.email, name: user.name },
  callbackUrl: "https://app.example.com/checkout/success",
  idempotencyKey: `checkout_${order.id}`,                 // safe to retry this call
});

if (!result.ok) return errorResponse(result.error);
redirect(result.value.authorizationUrl!);
```

- `customer` variants: `{ kind: "new", email, name?, phone? }`,
  `{ kind: "existing", providerCustomerId }`, `{ kind: "inline", customer }`.
- Optional: `metadata` (≤20 keys on Bachs), `expiresAt` (Bachs clamps to 24 h),
  `channels` (best-effort mapping to Bachs corridors; unknown non-OPay channels fall back to
  all). `"opay"` is Bachs Pay with OPay on NGN checkouts only and is **fail-closed**: a
  non-NGN or no-amount-currency/catalog request returns `ValidationError` before calling
  Bachs instead of offering all corridors. `["opay"]` sends only `NGN_OPAY`; add
  `"bank_transfer"` explicitly to offer both. OPay payments cannot be refunded through Bachs.
- **Bachs `success_url`/`cancel_url` must be publicly reachable** — `localhost` is rejected even
  in sandbox. Use a tunnel while developing.
- `result.value.id` is the provider resource id. On Bachs that is the checkout id (`chk_...`);
  the payment id (`ch_...`) only exists after payment.

### 2.2 Sell a catalog product (required for subscriptions)

```ts
const checkout = await client.payments.initialize({
  amount: Money({ amount: 2900, currency: "USD" }),   // ignored on the cart path
  reference: PaymentReference(`sub_${user.id}_${Date.now()}`),
  customer: { kind: "existing", providerCustomerId: customer.id },
  products: [{ productId: "prod_abc123", quantity: 1 }],
  callbackUrl: "https://app.example.com/billing/success",
});
```

- `products` sends a provider cart instead of an ad-hoc amount. Bachs **requires** a cart to
  start a subscription; ad-hoc pricing only sells one-off amounts.
- Paystack rejects `products` with `UnsupportedProviderError` — check the provider before using it.
- Pay-what-you-want: add `amount` to the cart item (`{ productId, amount: Money(...) }`).

### 2.3 Verify on the return page

```ts
// Bachs appends ?checkout_id=chk_... to your success_url.
const result = await client.payments.verify(PaymentReference(searchParams.checkout_id!));
if (result.ok && result.value.status.kind === "success") showReceipt(result.value);
```

- **Paystack** verifies by your reference. **Bachs** has no reference lookup: pass a checkout id
  (`chk_`) or a payment id (`ch_`/`pay_`/`chrg_`). Passing your own reference returns a clear
  `ProviderBadRequestError` — that is by design, not a bug to work around.
- Treat `verify()` as a convenience for the browser landing. Fulfilment still comes from the webhook.

### 2.4 Fetch and list

```ts
const payment = await client.payments.fetch("ch_1a2b3c4d5e6f");

const page = await client.payments.list({ page: 1, perPage: 50, status: "succeeded" });
if (page.ok) {
  page.value.items;      // Payment[]
  page.value.total;
  page.value.nextCursor; // Bachs: pass as { cursor: page.value.nextCursor }
}
```

- Bachs lists `page`/`perPage` internally as `limit`/`offset`, but the SDK accepts `cursor` too
  (preferred for Bachs) and returns `nextCursor`.
- Unsupported filters (Bachs: `from`/`to`/`customer`) are logged and ignored — never assume they applied.

### 2.5 Statuses

| `status.kind` | Meaning | Fulfil? |
|---|---|---|
| `initialized` | created, not yet paid | no |
| `pending` | in progress (Bachs: processing/underpaid) | no |
| `success` | money collected (`paidAt`) | **yes** |
| `failed` | declined (`reason`, `failedAt`) | no |
| `abandoned` | expired/cancelled | no |
| `refunded` | refunded (`refundedAt`, `refundId`) | reverse the entitlement |

`isFinalStatus(status)` / `isTransitionAllowed(from, to)` are exported. An unrecognised provider
status maps to `pending`, never to `success`.

## 3. Webhooks

### 3.1 Receive and verify

```ts
// Next.js App Router
export async function POST(request: Request) {
  const rawBody = await request.text();                      // RAW. Not request.json().
  const signature = request.headers.get("x-bachs-signature-v2") ?? "";

  const result = await client.webhooks.receive({
    provider: "bachs",                                       // optional; omit to auto-detect
    rawBody,
    signature,
    headers: Object.fromEntries(request.headers.entries()),   // Bachs needs several headers
  });

  if (!result.ok) return new Response("invalid", { status: 401 });

  const event = result.value;
  if (event.type === "payment.succeeded") await fulfilOrder(event.payload);
  return Response.json({ received: true });                   // 2xx within 10 s
}
```

- Signature requirements: **Paystack** HMAC-SHA512 in `x-paystack-signature` (signed with
  `webhookSecret ?? secretKey`). **Bachs** HMAC-SHA256 over `"{timestamp}.{rawBody}"` in
  `x-bachs-signature-v2` (or `x-bachs-signature` + `x-bachs-timestamp`), signed with the
  endpoint's `whsec_...`. Bachs **requires** `webhookSecret`; there is no fallback to the API key.
- Both verify the exact bytes. `Buffer.from(await req.arrayBuffer())` works too.
- Return `2xx` as soon as the event is stored, do slow work after. Return `5xx` to be retried
  (Bachs retries 5 times over ~80 minutes); return `400` only to refuse a delivery.
- Deduplicate on `event.id` — deliveries are at-least-once and may arrive out of order. Compare
  `event.createdAt` before overwriting stored state.

### 3.2 Event names

`event.type` is normalised across providers; `event.originalType` keeps the provider's name and
`event.raw` the full envelope.

| Provider event (Bachs) | `event.type` | Paystack equivalent |
|---|---|---|
| `collection.succeeded` | `payment.succeeded` | `charge.success` |
| `collection.failed` | `payment.failed` | `charge.failed` |
| `collection.underpaid` | `payment.underpaid` | — |
| `refund.created` / `refund.paid` / `refund.failed` | `refund.initiated` / `refund.succeeded` / `refund.failed` | `refund.pending` / `refund.processed` / `refund.failed` |
| `payout.*` | `transfer.initiated` / `transfer.succeeded` / `transfer.failed` | `transfer.*` |
| `customer.subscription.created/updated/deleted` | `subscription.created/updated/canceled` | — |
| `invoice.created/paid/payment_failed` | `invoice.created` / `invoice.paid` / `invoice.payment_failed` | — |
| `checkout.completed` / `checkout.expired` | same names | — |
| `dispute.created` / `dispute.updated` / `dispute.won` / `dispute.lost` | same names | — |
| `customer.*`, `conversion.*`, `payment_method.saved` | pass-through names | — |

`event.payload` is the provider's `data` object (e.g. `charge_id`, `reference`, `metadata`).
Anything unmapped becomes `type: "unknown"` with `originalType` preserved — never silently dropped.

Verified Bachs refund events also expose `event.refund` (`RefundWebhook`), and verified dispute
events expose `event.dispute` (`Dispute`). The typed view is a projection of the payload:
refund webhooks omit currency and lifetime timestamps, so `event.refund.amount` is present only
when the payload itself carries both amount and currency. Dispute statuses `won`, `lost`,
`closed` and `prevented` are terminal, unknown statuses are not, and `responseDeadlineAt` is a
snapshot that can move without another webhook. If required fields are missing, the raw
`payload` / `raw` remain available and the typed view is simply absent.

### 3.3 React in-process

```ts
client.events.on("payment.succeeded", (event) => orderService.fulfil(event.payment.reference));
client.events.on("subscription.canceled", (event) => accessService.revoke(event.subscription.id));
```

Webhook handling emits `webhook.received`; `verify()` emits `payment.succeeded`/`payment.failed`;
refund and transfer calls emit their own events. Facade-driven subscription updates/cancellations
emit `subscription.updated`/`subscription.canceled`.

## 4. Refunds

```ts
const refund = await client.refunds.create({
  paymentId: "ch_1a2b3c4d5e6f",                 // the charge id, not your reference
  reason: "Customer requested cancellation",
  reference: `refund_${order.id}`,              // app-owned; unique
  idempotencyKey: `refund_${order.id}`,
  // amount: Money({ amount: 250000, currency: "NGN" }),  // omit for a full refund
});

if (refund.ok && refund.value.status.kind === "pending") {
  // Also true for Bachs "processing": async. Wait for refund.succeeded / refund.failed,
  // or poll client.refunds.fetch(refund.value.id).
}
```

- Bachs refunds are **asynchronous** and limited to **one non-failed refund per charge**. A
  partial refund forecloses the rest; a failed refund releases the charge again. The adapter
  checks `is_refundable` before creating anything.
- A partial refund is sized in the **settlement** currency, which is not always the charge
  currency (Bachs adaptive pricing converts some charges). Pass `Money` with the right currency:
  the adapter validates it against the charge and returns a `ValidationError` locally instead of
  sizing a refund in the wrong currency. `Payment.settlementAmount` carries the settlement side
  where the provider publishes it (list items).
- Refunds return to the customer's original rail. Pay with OPay (`channel: "opay"`) payments cannot be refunded through Bachs. `client.refunds.fetch(id)` works on both providers.
- Paystack refunds can sit in `needs-attention`, which means the merchant must supply the
  customer's bank details before the money moves. The SDK reports it as `status: "pending"` with
  `providerStatus: "needs-attention"` — do not treat it as progress or as a failure.
- `idempotencyKey` on a refund is honoured by Bachs (per-refund key). Paystack has no refund
  idempotency, so serialise refund attempts per payment.

## 5. Payouts (the transfers API)

```ts
const recipient = await client.transfers.createRecipient({
  name: "Treasury NGN", accountNumber: "0123456789", bankCode: "058", currency: "NGN",
});

const payout = await client.transfers.initiate({
  amount: Money({ amount: 500000, currency: "NGN" }),
  currency: "NGN",                              // must equal amount.currency
  recipientCode: recipient.value.code,          // pd_... on Bachs, RCP_... on Paystack
  reference: "payout_2026_10_16_001",
  idempotencyKey: "payout_2026_10_16_001",
});
```

- Bachs calls these **payouts**; the SDK exposes them through `client.transfers` because that is
  the same concept as Paystack's transfers.
- New Bachs destinations start in `pending_review` and are not payable until approved in the
  dashboard — `createRecipient` succeeding does not mean money can move yet. The created
  recipient carries `status` (`"pending_review" | "approved" | "rejected"`), so wait for
  `"approved"` instead of discovering it when a payout is rejected.
- Paystack requires the payout `reference` to be 16-50 characters of `[a-z0-9-_]`; the SDK
  validates it locally and refuses the call otherwise. Kenya MPESA payouts need
  `accountReference`.
- **Cross-currency payouts (Bachs):** quote first —
  `client.transfers.createQuote({ fromCurrency, toCurrency, amount })` — then
  `initiate({ quoteId, recipientCode, reference, currency })` with no `amount`. Passing both
  `amount` and `quoteId`, or neither, throws `ValidationError`.
- A payout the provider reports as `pending` with `requiresAction: true` is waiting on **you**
  (Paystack `otp`): finalize it in the provider dashboard.
- `Transfer.fee` / `totalDebited` (in `sourceCurrency`) and `amount` (destination currency) are the
  figures to reconcile against on Bachs.
- Crypto destinations (`USDT_TRC20`, …) are unsupported: they are not ISO-4217 currencies and
  fail validation deliberately.
- Also available: `listBankCodes(currency)`, `resolveAccount({ accountNumber, bankCode, currency })`,
  `fetch(id)`, `list(query)`. `transfer.status.kind` ∈ pending/processing/succeeded/failed/reversed.

## 6. Products (the billing catalog)

```ts
const product = await client.products.create({
  name: "Pro Plan",
  description: "Monthly access",
  price: { priceType: "fixed", currency: "USD", amount: Money({ amount: 2900, currency: "USD" }) },
  billingCycle: RecurringCadence({ interval: "month", frequency: 1 }),
  trialPeriod: RecurringCadence({ interval: "day", frequency: 14 }),   // optional
});
```

- `priceType`: `"fixed"` (needs `amount`), `"free"`, `"custom"` (pay-what-you-want; optional
  `presetAmount`, `minimumAmount`, `maximumAmount`).
- Local pricing: `price.currencyOptions: [{ currency: "NGN", amount: Money(...) }]`. Bachs only
  charges an option when adaptive pricing is on.
- `billingCycle` is **immutable** — a different cadence is a new product. `UpdateProductInput`
  therefore has no `billingCycle`; this is a type-level guarantee, not a runtime error.
- Update the price with `client.products.update(id, { amount: Money(...) })` (fixed products) or
  `currencyOptions` (a **full replacement** — omitted currencies are removed).
- `archive(id)` stops selling; existing subscriptions keep billing. `unarchive(id)` restores.
- Pagination is cursor-based: `client.products.list({ includeArchived: true })` → pass
  `page.nextCursor` as `cursor` until `nextCursor` is null.
- `isRecurring(product)` tells you whether it can back a subscription.

## 7. Subscriptions

There is **no create-subscription call** on any provider: a subscription begins when a customer
completes a checkout for a recurring product (section 2.2), then arrives as
`subscription.created` / `customer.subscription.created`.

```ts
const page = await client.subscriptions.list({ customerId: customer.id, status: "active" });

const sub = page.ok ? page.value.items[0] : undefined;
if (sub && isSubscriptionActive(sub.status)) grantAccess(sub);
```

Statuses: `trialing` (+`trialEnd`), `active`, `pastDue`, `unpaid`, `canceled` (+`canceledAt`),
`paused`. Helpers: `isSubscriptionActive`, `isSubscriptionDelinquent`, `isFinalSubscriptionStatus`.
An unrecognised provider status maps to `paused` — it never silently grants access.

```ts
// Change plan. Proration defaults to invoice_now; also next_cycle | none.
await client.subscriptions.update(sub.id, { productId: premiumId, prorationBehavior: "invoice_now" });

// Move or end a trial: a future date extends it; now/past ends it and bills immediately.
await client.subscriptions.update(sub.id, { trialEnd: new Date("2026-12-01T00:00:00Z") });

// Swap the card; on a past_due/unpaid subscription this retries immediately.
await client.subscriptions.update(sub.id, { paymentMethodId: "pm_new456" });

// Cancel: at the period end (access continues) or immediately (the default).
await client.subscriptions.cancel(sub.id, { atPeriodEnd: true, reason: "too expensive" });
```

- **Exactly one intent per `update()` call** — `productId`, `trialEnd`, `paymentMethodId`, or
  `metadata`. Combining them, or passing none, throws `ValidationError` before any network call.
  `prorationBehavior` rides along with `productId` and is not an intent by itself.
- A plan change must bill on the same interval and be priced in the subscription currency;
  the provider rejects otherwise with `ProviderBadRequestError`.
- Failed renewals follow the provider's dunning (Bachs: retries at ~1/4/9 days, then cancel or
  unpaid per account settings; the customer gets a hosted card-update link).
- `subscriptions.fetch(id)` for a single subscription; `list({ page, limit, customerId, status })`
  pages by number on Bachs.

## 8. Customers and the portal

```ts
const customer = await client.customers.create({ email: user.email, name: user.name });
await client.customers.update(customer.value.id, { name: "Ada L" });
const results = await client.customers.list({ search: "ada" });   // email or name
const found = await client.customers.fetch(customer.value.id);
```

```ts
const session = await client.customers.createPortalSession(customerId);
if (session.ok) redirect(session.value.url);
```

- Creating a customer up front lets you pass `{ kind: "existing", providerCustomerId }` to
  checkouts and hand the customer a portal session immediately.
- The portal is hosted by the provider (subscriptions, invoices, cards, profile — per your portal
  settings) and gives you self-service and dunning recovery for free.
- **The portal URL is a credential**: short-lived, not logged by the SDK, and it must not be
  cached or persisted. Mint one per request.

## 9. Errors

| Error | When | Retry? |
|---|---|---|
| `ProviderBadRequestError` (400) | provider rejected the input | no — fix the input |
| `ProviderUnauthorizedError` (401/403) | bad key or missing scope | no |
| `ProviderNotFoundError` (404) | unknown id | no |
| `ProviderConflictError` (409) | duplicate reference / idempotency conflict (409) | maybe — reconcile first |
| `ProviderRateLimitError` (429) | rate limited | yes, after `Retry-After` |
| `ProviderUnavailableError` (502) | provider 5xx | yes |
| `NetworkError` (502) / `TimeoutError` (504) | transport | yes |
| `VerificationError` (422) | the provider answered a verify/fetch with a rejection (unknown reference) | no |
| `WebhookValidationError` (401) | bad signature/body | n/a |
| `UnsupportedProviderError` (501) | capability missing on this provider | no — change provider |
| `RefundError` (422) | the provider refused the refund itself (not refundable, already refunded) | no |
| `InternalError` (500) | the provider cannot serve the call at all (e.g. fetch refund unsupported) | no |
| `ProviderError` (502) | unclassified provider failure, or a response that did not match its documented shape | reconcile before retrying |
| `ValidationError` / `ConfigurationError` | **thrown** programmer errors | no |

Useful fields on every error: `code` (`ErrorCode.*`), `category` (`ErrorCategory.*`), `httpStatus`,
`isRetryable`, `provider`, `providerCode`, `correlationId`, `meta`. Messages are safe to show users.
The HTTP client retries `GET`/`HEAD` (`retry.maxRetries`, default once) with a jittered delay that
honours a provider `Retry-After`; **mutating calls are never retried automatically**. Whether a
manual retry is safe depends on the provider: `supportsIdempotencyKey` is `true` for Bachs and
`false` for Paystack.

Treat `ProviderUnavailableError` and 5xx on an uncertain write as "unknown", not "failed":
reconcile (fetch by reference/id) before retrying.

## 10. Testing without network

```ts
import { createMockClient } from "@theengineerscanvas/payment";

const { client, http } = createMockClient({ provider: "bachs", webhookSecret: "whsec_test" });
http.on("POST", "/v1/checkout-sessions", {
  status: 201,
  body: JSON.stringify({ checkout_id: "chk_1", checkout_url: "https://checkout.bachs.io/c/x", status: "open" }),
});

const result = await client.payments.initialize({ ... });
expect(result.ok).toBe(true);
```

- `http.getRequests()` exposes every request for assertions (URL, method, body).
- `http.on()` is fluent (`http.on(a).on(b)`) and `http.reset()` clears both stubbed responses and recorded requests.
- **Bachs webhook payloads are not REST payloads.** The charge is under
  `payload.charge_id` (there is no `payment_id`), `payload.status` is uppercase
  (`"SUCCEEDED"`), and `payload.settlement_amount` can be the literal string
  `"None"`. Read the id and status you need; do not feed webhook amounts into
  money parsing.
- **Stub exact URLs for non-GET calls.** Matching tries the full method+URL first, then falls back to the **first** stub (in registration order) whose pattern is a *substring* of the request URL; the fallback ignores the method. That means a prefix stub shadows everything after it, so register the most specific stubs first and use full URLs for POST/PATCH/DELETE (a bare `/v1/products` stub would otherwise satisfy both `POST /v1/products` and `GET /v1/products/…`).
- A response `>= 400` becomes a `ProviderError` with that status, so error paths are testable.
- Webhooks: sign a body yourself with `crypto.createHmac` and call `client.webhooks.receive(...)`.
- The repo's own fixtures live in `tests/fixtures/bachs-*.json` and `tests/fixtures/paystack-*.json`
  and are the reference shapes for realistic payloads.

## 11. Capability matrix and unsupported operations

| Capability | Paystack | Bachs |
|---|---|---|
| One-off checkout | yes | yes |
| Catalog checkout (`products`) | no (`UnsupportedProviderError`) | yes |
| Verify by app reference | yes | no (ids only) |
| Refunds (partial) | yes, multiple | yes, one non-failed per charge |
| Payouts / transfers | yes | yes |
| Products & subscriptions | no | yes |
| Customers & portal | no | yes |
| Crypto rails | n/a | not representable in `Currency` |

Calling a missing capability does **not** throw: every method resolves to
`UnsupportedProviderError` (`error.code === ErrorCode.UNSUPPORTED`). `isSubscriptionProvider(provider)`
and `client.providers.capabilities(id)` let you branch up front if you prefer.

## 12. Pitfalls checklist

- [ ] Money passed as minor units, never dollars/naira.
- [ ] `result.ok` checked before using `result.value`.
- [ ] Payment references unique per business operation; idempotency keys passed on create/refund/payout.
- [ ] Fulfilment driven by webhook events, not redirects.
- [ ] Webhook route reads the raw body and returns 2xx quickly; events deduped by `event.id`.
- [ ] Bachs `webhookSecret` set (`whsec_...`) — verification fails without it.
- [ ] `success_url`/`cancel_url` publicly reachable (no `localhost` on Bachs, sandbox included).
- [ ] Subscription checkout passes `products` and never reads `Payment.amount` from `initialize()`.
- [ ] Partial refunds are sized in the settlement currency, and `needs-attention` refunds are surfaced to an operator.
- [ ] Paystack payout references are 16-50 chars of `[a-z0-9-_]`.
- [ ] Cross-currency payouts quote first and send `quoteId` without `amount`.
- [ ] `subscriptions.update` sends exactly one intent.
- [ ] Portal URLs minted per request and never logged or cached.
- [ ] Bachs sandbox keys not pointed at production and vice versa.
