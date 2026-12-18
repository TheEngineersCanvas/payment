# Fixture provenance

Wire fixtures in this directory are the SDK's contract with the providers. They
are **copied verbatim** from a machine-readable vendor source, never
hand-idealised, and the copy is what the mappers are tested against.

## Rule

> A fixture must be traceable to a vendor document sample or a recorded sandbox
> capture, at a named URL or with the capture date, before it is committed.

This rule exists because three shipped bugs (`Invalid Date` on every Paystack
transfer, `paymentId: "undefined"` on `refunds.fetch`, `"[object Object]"`
recipient codes) all survived CI on fixtures that had been written from memory
with the wrong field names. `tests/contract/layer-boundaries.spec.ts` cannot see
this class of error — only the vendor contract can.

## Provenance

| Fixture | Source |
|---|---|
| `paystack-initialize.json` | https://paystack.com/docs/api/transaction/#initialize (sample response) |
| `paystack-verify.json` | https://paystack.com/docs/api/transaction/#verify (sample response) |
| `paystack-list.json` | https://paystack.com/docs/api/transaction/#list (sample response) |
| `paystack-refund.json` | https://paystack.com/docs/api/refund/#create (sample response — `transaction` is an object here) |
| `paystack-refund-fetch.json` | https://paystack.com/docs/api/refund/#fetch (sample response — `transaction` is a numeric id here) |
| `paystack-webhook.json` | https://paystack.com/docs/payments/webhooks/ (payload shape) |
| `bachs-checkout-create.json` | `docs.bachs.io/docs/openapi/openapi.json` → `CreateCheckoutSessionResponse` |
| `bachs-checkout-get.json` | OpenAPI → `CheckoutSessionApiResponse` |
| `bachs-payment-get.json` | OpenAPI → `PaymentResponse` |
| `bachs-payment-list.json` | OpenAPI → `PaymentListItemResponse` |
| `bachs-refund-create.json` | OpenAPI → `RefundResponse` |
| `bachs-refund-get.json` | OpenAPI → `RefundResponse` |
| `bachs-webhook-collection-succeeded.json` | **Real sandbox delivery** captured 2026-10-19 (body; re-signed in tests with a test secret) |
| `bachs-webhook-checkout-completed.json` | **Real sandbox delivery** captured 2026-10-19 |
| `bachs-webhook-customer.created.json` | **Real sandbox delivery** captured 2026-10-19 |
| `bachs-webhook-refund.created.json` | **Real sandbox event-history capture** 2026-12-18 (`GET /v1/webhooks/events/{event_id}`; re-signed in tests with a test secret) |
| `bachs-webhook-dispute-created.json` | **Documented sample, not live capture** — https://docs.bachs.io/guides/webhooks/events/dispute-created (2026-12-18) |
| `bachs-webhook-dispute-updated.json` | **Documented sample, not live capture** — https://docs.bachs.io/guides/webhooks/events/dispute-updated (2026-12-18) |
| `bachs-webhook-dispute-won.json` | **Documented sample, not live capture** — https://docs.bachs.io/guides/webhooks/events/dispute-won (2026-12-18) |
| `bachs-webhook-dispute-lost.json` | **Documented sample, not live capture** — https://docs.bachs.io/guides/webhooks/events/dispute-lost (2026-12-18) |

## Real deliveries

The collection, checkout, customer and refund payloads are captured from the
live Bachs sandbox rather than copied from docs. They carry details the
documentation omits — uppercase `status`, `charge_id` instead of `payment_id`,
`settlement_amount: "None"`, and refund webhooks without a currency or lifetime
timestamps. The endpoint secret from those runs is **not** committed: the tests
re-sign each body with a local test secret, which exercises the real bytes
without storing a credential.

Refresh them with `bun run sandbox:probe` (reads the event API) or by running
`sandbox:e2e` against a receiver. The refund capture was read from the sandbox
event history after creating a refund against an existing paid charge.

## Documented samples without a live source

The dispute payloads are copied from Bachs' published event examples. They are
**not** live captures: the connected sandbox account has no disputes, and
`bachs trigger` cannot emit `dispute.*` events. Replacing them with a real card
dispute delivery is a future confirmation, not a reason to block the typed
model. Keep the provenance label until a real capture replaces each file.

## Refreshing

1. Re-read the vendor document (or make the call in the sandbox and save the
   response).
2. Keep the shape exactly as the vendor returns it, including field casing and
   nulls. Do not "fix" a field name to match the mapper.
3. Run `bun run test`. A mapper that reads the wrong field now fails here.
