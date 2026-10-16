# Task: Phase 7.1 — Bachs Provider Core (payments, webhooks, payouts)

**Date:** 2026-10-15

## Objective

Add Bachs (https://docs.bachs.io) as a first-class provider so a Next.js SaaS can take payments, refund them, receive webhooks, and pay out — through the same `@TheEngineersCanvas/payment` API that already fronts Paystack. Covers Bachs checkout sessions, payments, refunds, signed webhooks, and payouts. Subscriptions/products (Phase 7.2) and the AI-agent manifest (Phase 7.3) are separate tasks.

## Summary

Implemented `src/infrastructure/providers/bachs/` as a full `PaymentProvider` adapter with zero runtime dependencies, following the Paystack reference implementation. Money crosses the boundary exactly: the SDK keeps minor units, Bachs requires major-unit decimal strings, and `bachs-money.ts` is the only converter (string/BigInt arithmetic, no floats, XOF/XAF zero-decimal handled). `initialize()` creates a hosted checkout session with ad-hoc `pricing` and returns `checkout_url` as `authorizationUrl`; `verify()` dispatches by id prefix (`chk_` checkout session, `pay_`/`ch_`/`chrg_` payment) and rejects app-owned references with a clear message because Bachs has no lookup-by-reference. `refund()` reads the charge first (currency + `is_refundable` pre-check), then creates the refund and maps the asynchronous `processing|success|failed` states. Webhook verification prefers `X-Bachs-Signature-V2` (`t=` plus any `v1=`, rotation-safe), falls back to `X-Bachs-Signature` + `X-Bachs-Timestamp`, enforces a 300 s replay window (configurable via `options.webhookToleranceSeconds`), compares in constant time, and requires the endpoint signing secret (`whsec_...`) rather than falling back to the API key. Payouts map onto the existing transfers domain: `createRecipient` → payout destination, `initiateTransfer` → payout, plus bank reference and account-resolve endpoints. The sandbox host is derived from the `sk_sandbox_` key prefix unless `baseUrl` is set. Ten Bachs event families normalise onto the SDK's existing event vocabulary, so `client.events.on("payment.succeeded")` works for both providers.

## Files Changed

### New Files (9)

| File | Purpose |
|------|---------|
| `src/infrastructure/providers/bachs/bachs-money.ts` | Minor units ⇄ Bachs decimal string, exact arithmetic, currency exponents |
| `src/infrastructure/providers/bachs/bachs-types.ts` | Bachs wire DTOs (snake_case, from the Bachs OpenAPI schema) |
| `src/infrastructure/providers/bachs/bachs-mapper.ts` | Bachs responses → `Payment`, `RefundResult`, `Transfer`, `TransferRecipient`, `BankCode`, `WebhookEvent` |
| `src/infrastructure/providers/bachs/bachs-webhook.ts` | HMAC-SHA256 verification (V2 + legacy), replay window, event normalisation entry |
| `src/infrastructure/providers/bachs/bachs-adapter.ts` | `PaymentProvider` implementation (14 methods) |
| `src/infrastructure/providers/bachs/register.ts` | Registers the `bachs` provider factory |
| `src/infrastructure/providers/bachs/bachs-money.test.ts` | Precision, round-trip, zero-decimal, malformed input |
| `src/infrastructure/providers/bachs/bachs-mapper.test.ts` | Status/channel/fee tables, checkout, list, refund, payout, webhooks |
| `src/infrastructure/providers/bachs/bachs-webhook.test.ts` | Signature V2, rotation, staleness, tampering, unknown events |

### New Test Assets (9)

| File | Purpose |
|------|---------|
| `tests/contract/bachs-contract.spec.ts` | Bachs adapter runs the same provider contract as Paystack |
| `tests/fixtures/bachs-checkout-create.json` | `POST /v1/checkout-sessions` 201 |
| `tests/fixtures/bachs-checkout-get.json` | `GET /v1/checkout-sessions/{id}` with embedded charge |
| `tests/fixtures/bachs-payment-get.json` | `GET /v1/payments/{id}` |
| `tests/fixtures/bachs-payment-list.json` | `GET /v1/payments` page with `next_cursor` |
| `tests/fixtures/bachs-refund-create.json` | `POST /v1/refunds` 201 (processing) |
| `tests/fixtures/bachs-refund-get.json` | `GET /v1/refunds/{id}` (success) |
| `tests/fixtures/bachs-webhook-collection-succeeded.json` | `collection.succeeded` envelope |
| `src/infrastructure/providers/bachs/register.ts` | side-effect registration |

### Modified Files (6)

| File | Change |
|------|--------|
| `src/application/ports/payment-provider.ts` | `ListQuery.cursor?` and `Page.nextCursor?` — additive, cursor pagination |
| `src/domain/provider/provider.ts` | `Provider` union gains `"bachs"` |
| `src/public-api/client.ts` | Side-effect import of the Bachs registration; `fromEnv()` reads Bachs variables |
| `package.json` | Version `0.1.0-RC10` |
| `docs/memory/current-state.md` | Sprint, feature, status |
| `docs/memory/important-context.md` | Bachs integration rules |

## Design Decisions

1. **Money conversion lives in the adapter, not the domain.** Bachs' own instruction is "never use minor units"; the SDK's rule is "always minor units". Both can hold because `bachs-money.ts` converts at the boundary only, using `BigInt`-backed string arithmetic. `0.29 * 100 === 28.999999999999996` in IEEE-754, so floats were never an option. Extra fraction digits are accepted only when they are trailing zeros (`"500.00"` XOF), which keeps the adapter lenient about provider padding while refusing silent rounding.
2. **`verify()` by provider id, not by reference.** Bachs exposes no reference lookup on any endpoint. `initialize()` returns the checkout id as `Payment.id`, Bachs appends `?checkout_id=` to `success_url`, and webhooks carry `charge_id`, so verification is by id in practice. An app-owned reference produces an explicit `ProviderBadRequestError` instead of a misleading 404. Webhooks remain the fulfilment source of truth.
3. **Payouts map onto the transfers port.** Bachs' "transfers" are Connect platform↔account movements; its *payouts* are the Paystack-transfers equivalent. Mapping `initiateTransfer` → `POST /v1/payouts` keeps `client.transfers` meaningful for both providers.
4. **`refund()` reads the charge first.** Bachs refunds are async, capped at one non-failed refund per charge, and the refund object carries no currency. One extra `GET /v1/payments/{id}` buys the currency for exact minor-unit mapping and the documented `is_refundable` pre-check, avoiding a guaranteed-failing request.
5. **The webhook signing secret is required for Bachs.** Paystack signs with the secret key; Bachs signs with a per-endpoint `whsec_...`. Falling back to the API key would guarantee verification failures, so `parseWebhook` returns a clear `WebhookValidationError` instead.
6. **Sandbox routing by key prefix.** `sk_sandbox_` → `https://sandbox-api.bachs.io`, everything else → production, with `baseUrl` as an override. This removes the most common live/sandbox mistake.
7. **Unknown Bachs statuses map to `pending`.** Bachs adds statuses and fields without notice (their docs say so explicitly). Fail-safe mapping means an unrecognised status neither fulfils an order nor writes it off.
8. **Lenient DTOs, non-strict parsing.** Only consumed fields are declared and nothing validates exhaustively, matching Bachs' warning that strict deserialisation will break on added fields.

## API Changes

- **New provider id:** `"bachs"` — `Provider` union literal added (additive).
- **New optional fields:** `ListQuery.cursor` (opaque cursor for the next page) and `Page.nextCursor` (opaque next cursor, `null` when exhausted, `undefined` for offset-only providers). Both additive under the "Evolving" tier in `docs/api-stability.md`; Paystack behaviour is unchanged.
- **New env fallbacks in `createPaymentClient.fromEnv()`:** `TEC_PAYMENT_BACHS_SECRET_KEY` / `BACHS_SECRET_KEY`, `TEC_PAYMENT_BACHS_WEBHOOK_SECRET` / `BACHS_WEBHOOK_SECRET`, `TEC_PAYMENT_BACHS_BASE_URL` / `BACHS_BASE_URL`, `TEC_PAYMENT_BACHS_TIMEOUT_MS`.
- **New normalised webhook event types** (all plain strings on `WebhookEvent.type`): `payment.underpaid`, `checkout.completed`, `checkout.expired`, `subscription.created|updated|canceled`, `invoice.created|paid|payment_failed`, `customer.created|updated`, `dispute.created|updated`, `conversion.completed|failed`, `payment_method.saved`. Unmapped types remain `unknown` with `originalType` preserved.
- No breaking changes. Existing Paystack consumers see no behavioural difference.

## Database Changes

None. The SDK is stateless; applications own persistence.

## Security Review

- **Signature verification:** HMAC-SHA256 over `"{timestamp}.{rawBody}"`; `X-Bachs-Signature-V2` accepts any matching `v1=` (rotation-safe), legacy header pair supported; comparison uses `crypto.timingSafeEqual` with a length check; 300 s replay window, configurable.
- **Raw body integrity:** verification consumes the exact bytes received; nothing re-serialises the payload first. Documented requirement for consumers (Next.js: `await req.text()` / `arrayBuffer`).
- **Swallowed signature errors:** a `WebhookValidationError` is returned for missing headers, stale timestamps, malformed JSON, and mismatched digests; none of them throws.
- **Secret handling:** the signing secret is never logged and never returned in a public type. `fromEnv()` intentionally does not fall back from `BACHS_WEBHOOK_SECRET` to the API key.
- **Transport:** `FetchHttpClient` refuses `http://` URLs; the adapter only ever calls Bachs over HTTPS and never fetches `checkout_url` server-side.
- **Idempotency:** `Idempotency-Key` is forwarded on checkout creation, refunds, and payouts when the caller supplies one. Bachs binds keys to method + path + body for 24 h and returns `409 IDEMPOTENCY_CONFLICT` on reuse with a different body.
- **Least privilege:** documented scopes are `payments:read/write`, `payouts:read/write`, `products:read` for health. No key material appears in errors; provider errors carry a truncated response body.
- **No injection surface:** all path segments are `encodeURIComponent`-encoded and query strings are built with `URLSearchParams`.

## Testing Guide

```bash
bun run check-types   # tsc --noEmit, 0 errors
bun run lint          # eslint src/ tests/, 0 errors
bun run test          # 235 passing, 6 skipped (integration gates)
bun run test:dist     # builds ESM+CJS and smoke-tests the artifacts
```

### New Tests

| Test file | Tests | Coverage |
|-----------|-------|----------|
| `bachs-money.test.ts` | 16 | Round-trip, precision limits, trailing-zero leniency, XOF/XAF, overflow, malformed input |
| `bachs-mapper.test.ts` | 34 | Payment/checkout/list status tables, fees, channels, refunds, payouts, destinations, banks, webhook normalisation |
| `bachs-webhook.test.ts` | 14 | V2 + legacy signatures, rotation with multiple `v1=`, staleness, tolerance config, tampering, malformed bodies, unknown events |
| `tests/contract/bachs-contract.spec.ts` | 21 | initialize (including the wire-format assertion that amounts are decimal strings), verify by both id families, fetch, list + cursor, capabilities, health, refund (full + partial + not-refundable), fetchRefund, parseWebhook |

### Manual Testing (sandbox)

1. Create a Bachs account, open the developer section, create a sandbox key (`sk_sandbox_...`) and a webhook endpoint pointing at a public URL (a tunnel such as `cloudflared` or `ngrok` — **Bachs rejects `localhost` and private addresses for `success_url`/`cancel_url`, even in sandbox**). Copy the endpoint signing secret (`whsec_...`).
2. Export `TEC_PAYMENT_BACHS_SECRET_KEY`, `TEC_PAYMENT_BACHS_WEBHOOK_SECRET`, and `TEC_PAYMENT_DEFAULT_PROVIDER=bachs`, then `createPaymentClient.fromEnv()`.
3. `client.payments.initialize({...})` → open `authorizationUrl`; pay with a success card (`4000000000000002` declines, any other number succeeds on the sandbox page).
4. Confirm `collection.succeeded` arrives and `client.webhooks.receive({ rawBody, signature, headers })` returns `ok: true` with `type === "payment.succeeded"`. Fulfil on the webhook, not the redirect.
5. `client.payments.verify(PaymentReference(checkoutIdFromRedirect))` → `kind === "success"`; `client.payments.fetch(chargeId)` → same amount in minor units.
6. `client.refunds.create({ paymentId: chargeId, reason: "test", reference: "refund-1" })` → `processing`, then a `refund.paid` webhook → `succeeded`. Partial refunds first, then confirm a second refund is refused (one refund per charge).
7. Payouts: `client.transfers.createRecipient({ name, accountNumber, bankCode, currency: "NGN" })` (destination starts `pending_review`), then `client.transfers.initiate(...)` and watch `payout.paid`/`payout.failed`.
8. Negative checks: `verify(PaymentReference("order_123456"))` returns the guidance error; a tampered webhook body is rejected; a stale timestamp is rejected.

## Risks

- **Settlement-currency refund assumption.** Partial refund amounts are converted using the charge's `currency`; when Bachs adaptive pricing converts a charge, the refund expects the *settlement* currency, which the payment detail endpoint does not expose. Recorded as technical debt.
- **Crypto rails are unrepresentable.** `USDT_TRC20`-style currencies fail the ISO-4217 `Currency` validator, so crypto payments and payout destinations surface as parse/validation errors rather than silent corruption.
- **Bachs docs drift.** The written guides disagree with the OpenAPI schema in a few places (refund status `paid` vs `success`, payout filter enums). Mappers follow the OpenAPI schema and keep unknown values fail-safe.
- **Payout destinations need review.** A newly created destination is `pending_review` and not payable; the transfers domain has no field to carry that status, so it is documented instead.

## Future Improvements

- Phase 7.2: subscriptions, products, customers, and portal sessions behind provider-agnostic facades.
- Phase 7.3: Next.js examples (hosted + `bachs.js` overlay checkout, webhook route, portal), Bachs cookbook for AI agents, generated `public-api.json`.
- Surface `settlement_currency`/`settlement_amount` on `Payment` for full-refund parity.
- Crypto currency representation (asset + network) if Bachs crypto volumes justify it.

## Suggested Git Commit

```
feat(bachs): add Bachs provider core — payments, refunds, webhooks, payouts

- BachsAdapter implementing PaymentProvider (checkout sessions, payments,
  refunds, payouts, bank reference, account resolve)
- exact minor-units <-> decimal-string conversion (bachs-money.ts)
- HMAC-SHA256 webhook verification (X-Bachs-Signature-V2 with rotation support,
  legacy headers, 300s tolerance) and event normalisation
- sandbox/production routing from the key prefix
- additive ListQuery.cursor / Page.nextCursor for cursor pagination
- fromEnv() Bachs variables; Provider union gains "bachs"
- 85 new tests: unit (money, mapper, webhook) + Bachs provider contract
```
