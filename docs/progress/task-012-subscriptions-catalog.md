# Task: Phase 7.2 — Subscriptions, Catalog, and Billing Customers

**Date:** 2026-10-16

## Objective

Make the SDK usable for recurring revenue: products as the billing catalog, subscriptions created by completing a catalog checkout, subscription management (plan changes, trials, cancellation), billing customers, and hosted customer-portal sessions — all provider-agnostic, with Bachs as the first implementation.

## Summary

Added a `SubscriptionProvider` capability port and three provider-agnostic facades — `client.products`, `client.subscriptions`, `client.customers` — backed by new domain vocabulary (`Product`, `ProductPrice`, `RecurringCadence`, `Subscription`, `SubscriptionStatus`, `PortalSession`) and two domain events. The provider factory now returns `ProviderInstance` (`PaymentProvider & Partial<SubscriptionProvider>`), so Paystack remains a valid adapter with no changes while Bachs implements both ports; `isSubscriptionProvider()` narrows at runtime and every facade method on a non-supporting provider resolves to `UnsupportedProviderError` instead of throwing. Because a Bachs subscription can only start from a catalog checkout, `PaymentRequest` gained an optional `products` cart (`PaymentRequestItem[]`); the Bachs adapter sends `product_cart` instead of ad-hoc `pricing` when it is present, and Paystack explicitly rejects a cart rather than ignoring it. The Bachs billing surface (products with fixed/free/pay-what-you-want pricing and immutable cadence, subscriptions with Bachs' exactly-one-intent update rule and proration behaviour, customers with search, portal sessions) lives in `BachsSubscriptionClient`, split from the payment adapter and sharing one `BachsConnection` so the payment path did not grow.

## Files Changed

### New Files (21)

| File | Purpose |
|------|---------|
| `src/domain/product/recurring-cadence.ts` | Validated billing cadence (`interval` + positive `frequency`) |
| `src/domain/product/product-price.ts` | `ProductPrice`, `PriceType`, per-currency options |
| `src/domain/product/product.ts` | `Product` entity, `ProductStatus`, `isRecurring()` |
| `src/domain/subscription/subscription-status.ts` | Status union + `isSubscriptionActive/Delinquent/Final` |
| `src/domain/subscription/subscription.ts` | `Subscription` entity |
| `src/domain/customer/portal-session.ts` | Short-lived portal URL (documented as a credential) |
| `src/domain/events/subscription-updated.ts` | `subscription.updated` event |
| `src/domain/events/subscription-canceled.ts` | `subscription.canceled` event |
| `src/application/ports/subscription-provider.ts` | Capability port, inputs, `isSubscriptionProvider()` |
| `src/application/services/subscription-facade-deps.ts` | Shared facade deps + `unsupportedProviderError()` |
| `src/application/services/product-service.ts` | Catalog facade |
| `src/application/services/subscription-service.ts` | Subscription facade + single-intent validation + events |
| `src/application/services/customer-service.ts` | Customer facade + portal session |
| `src/errors/unsupported-provider-error.ts` | `UNSUPPORTED` / `unsupported`, HTTP 501, not retryable |
| `src/infrastructure/providers/bachs/bachs-primitives.ts` | Shared date/metadata mapping helpers |
| `src/infrastructure/providers/bachs/bachs-connection.ts` | Shared connection (base URL, secrets, timeout, environment) |
| `src/infrastructure/providers/bachs/bachs-subscription-mapper.ts` | Bachs DTO ⇄ domain mapping and request builders |
| `src/infrastructure/providers/bachs/bachs-subscription-client.ts` | 15-endpoint billing client implementing the port |
| `src/infrastructure/providers/bachs/bachs-subscription-mapper.test.ts` | 23 mapper/builder tests |
| `tests/contract/bachs-subscriptions.spec.ts` | 18 tests: catalog, catalog checkouts, products, subscriptions, customers, portal |
| `tests/contract/unsupported-subscriptions.spec.ts` | 7 tests: capability errors and multi-provider behaviour |

### Modified Files (13)

| File | Change |
|------|--------|
| `src/errors/error-codes.ts` | `UNSUPPORTED` code and `unsupported` category |
| `src/domain/payment/payment-request.ts` | Optional `products` cart + `PaymentRequestItem` |
| `src/domain/events/payment-events.ts` | Subscription events in the union |
| `src/application/payment-client.ts` | `products`, `subscriptions`, `customers` |
| `src/application/ports/provider-factory.ts` | `ProviderInstance`; `create()` returns it |
| `src/infrastructure/providers/provider-factory.ts` | Registry type → `ProviderInstance` |
| `src/infrastructure/providers/bachs/bachs-adapter.ts` | Implements both ports; cart path; connection refactor; delegations |
| `src/infrastructure/providers/bachs/bachs-mapper.ts` | Helpers moved to `bachs-primitives.ts` |
| `src/infrastructure/providers/bachs/bachs-types.ts` | Product/subscription/customer DTOs |
| `src/infrastructure/providers/paystack/paystack-adapter.ts` | Rejects catalog checkouts |
| `src/public-api/client.ts` | Wires the three facades; resolves the capability once |
| `src/public-api/index.ts` | New types, helpers, error, events |
| `src/adapters/nestjs/payment.service.ts` | Getters for transfers, products, subscriptions, customers |
| *(docs)* `bachs-guide.md`, `public-api.md`, `api-stability.md`, `roadmap/README.md`, `memory/*`, `CHANGELOG.md`, `README.md`, `package.json`, `version.ts`, two contract specs | Documentation, version, and export assertions |

## Design Decisions

1. **Capabilities are ports, not boolean flags.** `SubscriptionProvider` is a separate interface rather than more methods on `PaymentProvider`, so a payments-only adapter stays complete and cannot accidentally claim support. `ProviderInstance = PaymentProvider & Partial<SubscriptionProvider>` keeps the factory signature honest; `UnsupportedProviderError` per call (rather than throwing) means applications can call facades unconditionally.
2. **Catalog checkouts live on `PaymentRequest`.** A subscription cannot begin without a cart (Bachs: `SUBSCRIPTION_REQUIRES_CATALOG_PRODUCT`), and adding a second checkout method would have fragmented the client. An optional `products` field is additive under the Evolving tier; `amount` stays required because making it optional is a type-level break for readers (recorded as debt #26).
3. **Single-intent updates are enforced in the service.** Bachs rejects combined intents with a 400; failing locally with `ValidationError` before spending a round trip — and before any partial application — is strictly better, and it keeps the rule visible in one place.
4. **Unknown subscription statuses map to `paused`.** The provider adds statuses without notice; mapping an unrecognised value to `active` would silently grant access, which is the one failure mode a billing system must not have.
5. **Bachs billing logic is split out of the payment adapter.** `BachsSubscriptionClient` + shared `BachsConnection` keeps both files readable and keeps the payment adapter's contract tests untouched in behaviour.
6. **Facades do not hide capability detection from tests.** The capability is resolved once at client construction, so `client.products.list()` on Paystack never touches HTTP — verified by a test that asserts a failed result with `UNSUPPORTED`.

## API Changes

- **New `PaymentClient` members:** `products: ProductService`, `subscriptions: SubscriptionService`, `customers: CustomerService`.
- **New optional `PaymentRequest.products`:** `ReadonlyArray<PaymentRequestItem>` (`productId`, `quantity?`, `amount?`). `amount` is ignored on the cart path.
- **New error:** `UnsupportedProviderError` (code `UNSUPPORTED`, category `unsupported`, HTTP 501, not retryable).
- **New exports:** `Product`, `ProductPrice`, `PriceType`, `CurrencyPriceOption`, `RecurringCadence` (type + validator), `RecurringInterval`, `ProductStatus`, `Subscription`, `SubscriptionStatus`, `SubscriptionStatusKind`, `PortalSession`, `SubscriptionProvider`, `ProviderInstance`, `isSubscriptionProvider`, `isRecurring`, `isSubscriptionActive`, `isSubscriptionDelinquent`, `isFinalSubscriptionStatus`, `SubscriptionUpdated`, `SubscriptionCanceled`, and the input/query types for all three facades.
- **New events:** `subscription.updated`, `subscription.canceled` (emitted by the facades; webhooks continue to deliver the provider's `customer.subscription.*` normalised to the same names).
- **Behaviour change (Paystack):** `initialize()` with `products` now returns `UnsupportedProviderError` instead of ignoring the cart.
- No breaking changes. Paystack behaviour is otherwise identical.

## Database Changes

None. The SDK is stateless.

## Security Review

- **Credential handling:** portal-session URLs are never logged (`CustomerService` and `BachsSubscriptionClient` log only the customer id), and the type carries a "credential" warning. The API key is never included in any response type.
- **Authorisation scope:** catalog/billing endpoints need `products:read|write`, `customers:read|write` — documented so keys can be least-privileged.
- **Fail-safe state mapping:** unknown subscription status → no access; unknown product status → not sellable. Neither can silently enable an entitlement.
- **Input validation:** `RecurringCadence` validates interval and frequency; the subscription update intent rule is validated before any network call; quantity/amount validation is the provider's (`VALIDATION_ERROR` surfaces as `ProviderBadRequestError`).
- **No new attack surface:** same `HttpClient` (HTTPS-only, timeout, retry rules), path segments percent-encoded, no server-side fetching of provider URLs.
- **Idempotency:** catalog/billing mutations forward `Idempotency-Key` where the caller supplies one; Bachs accepts it on public POST/PATCH.
- **Error safety:** `UnsupportedProviderError` messages name the provider id only — no key material.

## Testing Guide

```bash
bun run check-types   # 0 errors
bun run lint          # 0 errors
bun run test          # 284 passing, 6 skipped (integration gates)
bun run test:dist     # builds ESM + CJS and smoke-tests both
```

### New Tests

| Test file | Tests | Coverage |
|-----------|-------|----------|
| `bachs-subscription-mapper.test.ts` | 23 | Product/price/cadence mapping, subscription statuses incl. fail-safe `paused`, period fallbacks, customers, portal sessions, request builders, decimal-string amounts |
| `tests/contract/bachs-subscriptions.spec.ts` | 18 | Catalog checkouts (`product_cart` vs `pricing`, pay-what-you-want amount), product CRUD + cursor paging, subscription list/fetch/update/cancel (DELETE with body), customers, portal session, parse-error surfacing |
| `tests/contract/unsupported-subscriptions.spec.ts` | 7 | Ten facade methods on Paystack return `UnsupportedProviderError` with the right code/category; Bachs serves all three facades; single-intent enforcement (zero and multiple intents throw); `subscription.canceled` reaches subscribers |
| `tests/contract/provider-contract.spec.ts` | +1 | Paystack rejects a catalog checkout without touching HTTP |

### Manual Testing (sandbox)

1. `client.products.create({ name: "Pro", price: { priceType: "fixed", currency: "USD", amount: Money({ amount: 2900, currency: "USD" }) }, billingCycle: RecurringCadence({ interval: "month", frequency: 1 }), trialPeriod: RecurringCadence({ interval: "day", frequency: 14 }) })` — verify the trial appears on the Bachs product.
2. `client.payments.initialize({ ..., products: [{ productId }], customer: { kind: "new", email } })` → pay in the sandbox → expect `collection.succeeded`, `customer.subscription.created`, `invoice.paid`.
3. `client.subscriptions.list({ status: "trialing" })` → confirm the trial end; then `update(id, { trialEnd: new Date() })` and confirm `subscription.updated` fires and an invoice is charged.
4. `update(id, { productId: otherProductId, prorationBehavior: "next_cycle" })` → confirm proration lands on the next invoice.
5. `cancel(id, { atPeriodEnd: true })` → status stays usable until the period ends; `cancel(id)` immediately → `canceled` plus `subscription.canceled`.
6. `client.customers.createPortalSession(customerId)` → open the URL, cancel from inside the portal, and confirm the same webhooks arrive.
7. Negative: `update(id, { productId, trialEnd })` throws `ValidationError`; `products.list()` on a Paystack client returns `UNSUPPORTED` with no network call.

## Risks

- **Catalog-checkout amount semantics.** `PaymentRequest.amount` is required but ignored when `products` is present; apps must still pass a value. Documented, and tracked as debt #26.
- **Subscription/customer cursors.** Those two lists paginate by offset but their responses still carry `next_cursor`; the facade exposes it while the request type expects `page`. Debt #30.
- **Product multi-currency read model.** Only `price` (with `currencyOptions`) is mapped, not the `prices[]` summary. Debt #27.
- **No address model.** `billing_address` is not exposed. Debt #28.

## Future Improvements

- Phase 7.3: committed Next.js examples, agent cookbook, `llms.txt`, generated `public-api.json`.
- Optional `billing_address` value object; map `prices[]` for `is_default` consumers.
- Discriminated checkout request (`amount` XOR `products`) in a major version.
- Paystack subscription support behind the same port (plans + subscriptions exist in its API).

## Suggested Git Commit

```
feat(billing): subscriptions, catalog, and billing customers

- SubscriptionProvider capability port + client.products / client.subscriptions
  / client.customers facades; UnsupportedProviderError per call instead of
  throwing, isSubscriptionProvider() + ProviderInstance for provider-aware code
- domain: Product, ProductPrice, RecurringCadence, Subscription,
  SubscriptionStatus (unknown statuses map to paused, never active),
  PortalSession, subscription.updated / subscription.canceled events
- catalog checkouts: PaymentRequest.products (required to start a subscription
  on Bachs); Paystack rejects carts explicitly
- Bachs billing client: products (fixed/free/custom, immutable cadence,
  trials), subscriptions (single-intent updates, proration, cancel at period
  end vs immediate), customers with search, hosted portal sessions
- NestJS facade getters for transfers/products/subscriptions/customers
- 49 new tests; docs, changelog, roadmap, memory updated; v0.1.0-RC11
```
