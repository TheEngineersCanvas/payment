# Project Memory: Current State

**Last updated:** 2026-10-16

---

## Current Sprint

v0.1.0-RC11 — Phase 7.2: subscriptions, catalog, and billing customers

## Completed Features

- [x] Phase 1–5: Foundation, Paystack adapter, refunds, quality hardening, NestJS adapter
- [x] Phase 6.1 (v0.1.0-RC3): Payment.fees, Payment.netAmount, Payment.accessCode; correlation IDs; fromEnv() provider-native fallback; NestJS webhookPath + logging
- [x] Phase 6.2 (v0.1.0-RC4): Transfers domain — Transfer, TransferRecipient, TransferStatus, BankCode; 4 transfer events; 6 use cases; TransferService; Paystack adapter; webhook mapper fix; 17 new tests
- [x] Phase 6.3 (v0.1.0-RC5): MockHttpClient + createMockClient() exported for consumer integration testing; NestJS throttler example (examples/nestjs/throttled-webhook.ts); README testing section + throttler docs; migration-guide.md "Testing with Mocks" section; contract test updated
- [x] Release prep (v0.1.0-RC6): Apache-2.0 license (LICENSE file shipped in tarball); CHANGELOG backfilled with RC2–RC5 + NestJS adapter entries; docs/roadmap/ created
- [x] Consumer SDK changes (v0.1.0-RC7): ResolveAccountResult gains accountNumber + optional bankId; Transfer gains transferCode; DEFAULT_WEBHOOK_PATH renamed to webhooks/payment (breaking); built-in zero-dep WebhookRateLimitGuard via rateLimit option (off by default)
- [x] Currency runtime export fix (v0.1.0-RC8): `export type { Currency }` → `export { Currency }` — CJS `require().Currency` was `undefined` (Tech Debt #20); contract test uses `Currency("NGN")` as value; dist smoke tests (`bun run test:dist`) guard built artifacts
- [x] Currency enum constants + doc truth (v0.1.0-RC9): `Currency.NGN`/`GHS`/`ZAR`/`KES`/`USD`/`EUR`/`GBP` constants merged onto the validator via namespace; `docs/public-api.md` Currency/Provider/PaymentReference/MinorUnits blocks corrected from fictional `__brand` shapes to real declarations
- [x] **Phase 7.1 — Bachs provider core (v0.1.0-RC10):** full Bachs adapter (checkout sessions with ad-hoc pricing, verify by `chk_`/`ch_`/`pay_`/`chrg_` id, fetch, cursor-capable list, refunds with `is_refundable` pre-check, payouts mapped onto the transfers port, bank reference, account resolve); exact minor-units ⇄ decimal-string money (`bachs-money.ts`, XOF/XAF zero-decimal); HMAC-SHA256 webhook verification (`X-Bachs-Signature-V2` with multi-`v1=` rotation support, legacy headers, 300 s tolerance) + event normalisation (10 families); sandbox/production routing from `sk_sandbox_` prefix; `fromEnv()` Bachs variables; additive `ListQuery.cursor` / `Page.nextCursor`; 85 new tests
- [x] **Phase 7.2 — subscriptions & catalog (v0.1.0-RC11):** provider-agnostic `client.products` / `client.subscriptions` / `client.customers` behind a new `SubscriptionProvider` port with `UnsupportedProviderError` per call for providers that lack it; `isSubscriptionProvider()` + `ProviderInstance`; catalog checkouts via `PaymentRequest.products` (required to start a subscription on Bachs; Paystack rejects them); Bachs products (fixed/free/custom, `billingCycle` immutable, `trialPeriod`), subscriptions (list/fetch/update with single-intent enforcement + `prorationBehavior`, cancel at period end vs immediate), customers CRUD with search, hosted portal sessions; `Subscription`/`Product`/`PortalSession` domain vocabulary + `RecurringCadence` validator + subscription events; unsubscribe-status mapping fails safe to `paused`; 49 new tests

## Current Feature

Phase 7.2 subscriptions & catalog (COMPLETE) — recurring billing works end-to-end on Bachs

## Next Planned Feature

**Phase 7.3 — Next.js examples + agent readiness (v0.1.0-RC12).** Committed Next.js examples (hosted checkout, `bachs.js` overlay checkout, webhook route, subscription checkout, portal-session route, `?checkout_id=` success page), a Bachs cookbook for AI agents (`docs/agents/`), root `llms.txt`, and a generated machine-readable `public-api.json` enforced against drift by a contract test. No MCP package in this phase (deliberately deferred).

**Provider sandbox validation** (Bachs sandbox with `sk_sandbox_` keys, Paystack test mode) remains the gate before v1.0.0 and runs alongside Phase 7.

## Known Blockers

None.

## Current Status

- **Build:** `tsup` produces clean ESM + CJS + .d.ts (no src/ leaks)
- **Types:** `tsc --noEmit` passes (0 errors)
- **Tests:** 284 unit/contract/integration tests pass (6 integration tests skipped without provider keys) + 2 dist smoke tests via `bun run test:dist`
- **Lint:** ESLint passes (0 errors, 0 warnings) with boundary enforcement
- **Coverage:** `@vitest/coverage-v8` with thresholds (65% statements, 60% branches, 65% functions, 65% lines)
- **Dependencies:** Zero runtime dependencies, zero npm packages in `dependencies`
- **License:** Apache-2.0 (LICENSE file shipped in tarball)
- **Docs:** 12 documentation files + 5 examples + contract tests for the public API surface and both provider adapters
- **Providers:** Paystack (payments, webhooks, refunds, transfers), Bachs (payments incl. catalog checkouts, webhooks, refunds, payouts, products, subscriptions, customers, portal)
- **Version:** 0.1.0-RC11
