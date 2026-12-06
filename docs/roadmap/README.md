# Roadmap

## Completed

| Phase | Version | Feature | Status |
|-------|---------|---------|--------|
| 1 | — | Skeleton: folder structure, type system, error hierarchy, branded primitives, `Result<T,E>` | ✅ |
| 2 | — | Paystack provider end-to-end: `createPaymentClient`, payment lifecycle, webhooks, refunds, event system | ✅ |
| 3 | — | Webhooks + refunds hardening: real HMAC verification, `parseWebhook`, `refundPayment`, `RefundService.fetch` | ✅ |
| 4 | — | Polish & release prep: ESLint boundaries, coverage, docs, examples, publish scripts | ✅ |
| 5 | — | NestJS adapter (`@theengineerscanvas/payment/nestjs`) | ✅ |
| 6.1 | v0.1.0-RC3 | SDK polish: `fees`/`netAmount`/`accessCode`, correlation IDs, `fromEnv()` fallback, NestJS `webhookPath` | ✅ |
| 6.2 | v0.1.0-RC4 | Transfers domain: `client.transfers` (6 methods), 4 transfer events, Paystack adapter, webhook fix | ✅ |
| 6.3 | v0.1.0-RC5 | DX: `createMockClient` + `MockHttpClient`, throttler example, testing guide | ✅ |
| Release prep | v0.1.0-RC6 | Apache-2.0 license, CHANGELOG backfill | ✅ |
| Consumer SDK changes | v0.1.0-RC7 | Webhook rate limiting (built-in), default path → `webhooks/payment`, `ResolveAccountResult` + `bankId`, `Transfer.transferCode` | ✅ |
| Consumer-found bugfix | v0.1.0-RC8 | `Currency` now a runtime export (was type-only → CJS `require().Currency` = `undefined`, consumer Tech Debt #20); dist smoke tests | ✅ |
| Currency ergonomics | v0.1.0-RC9 | `Currency.NGN` enum constants + validator namespace; docs branded-type blocks corrected (Currency/Provider/PaymentReference/MinorUnits) | ✅ |
| **7.1 Bachs provider core** | **v0.1.0-RC10** | **Bachs adapter: hosted checkout sessions, payments, refunds, HMAC-SHA256 webhook verification (`X-Bachs-Signature-V2` + rotation), payouts, bank reference, exact minor-units ⇄ decimal-string money, sandbox routing by key prefix** | ✅ |
| **7.2 Subscriptions & catalog** | **v0.1.0-RC11** | **`client.products` / `client.subscriptions` / `client.customers` (provider-agnostic), `SubscriptionProvider` port + `UnsupportedProviderError`, catalog checkouts (`PaymentRequest.products`), Bachs products/subscriptions/customers/portal sessions, subscription events** | ✅ |
| **7.3 Agent readiness** | **v0.1.0-RC12** | **`llms.txt`, generated + drift-tested `public-api.json`, `docs/agents/cookbook.md` shipped in the package, Next.js examples for the full Bachs flow (webhook route, one-off + subscription actions, overlay checkout, portal, success page)** | ✅ |
| Review fixes | v0.1.0-RC13 | Per-condition exports (CJS types), valid declarations under `skipLibCheck: false`, `Uint8Array` webhook bodies, docs corrections, layer-boundary canary, CI | ✅ |
| Review hardening | v0.1.0-RC14 | Redirects not followed, `Retry-After` honoured with jittered backoff, real 403 status, array-aware log redaction, `typesVersions`, Paystack existing-customer validation, rate-limit eviction, contract tests | ✅ |
| **Adoption readiness** | **v0.1.0-RC15** | **Vendor-contract correctness (Paystack transfer/refund shapes, webhook ids, bank pagination), settlement-currency refunds, `PaymentRequest` `amount` XOR `products`, payout quotes and destination kinds, error classification, retry/http config, mock matching, Apache-2.0 docs. Live sandbox validation suite + 32 assertions** | ✅ |
| **Public distribution** | **v0.1.0-rc.16** | **Lowercase npm scope, public npm release (`latest` + `next`), ordering-safe prerelease versions, tag-driven release workflow with provenance** | ✅ |

## In Progress

### Phase 7 — Bachs Provider

| Sub-phase | Version | Feature | Status |
|-----------|---------|---------|--------|
| 7.1 | v0.1.0-RC10 | Bachs provider core: payments, refunds, webhooks, payouts | ✅ |
| 7.2 | v0.1.0-RC11 | Subscriptions & catalog: products, subscriptions, customers, portal sessions, provider-agnostic facades, `UnsupportedProviderError` | ✅ |
| 7.3 | v0.1.0-RC12 | Agent readiness: `llms.txt`, generated `public-api.json` + drift test, agent cookbook, Next.js examples (webhook, checkout actions, overlay, portal, success page) | ✅ |

Phase 7 is additive; it does not change the v1.0.0 criteria.

## Active integration target

A Next.js (App Router) SaaS, Bachs, Naira, production. The checklist and the
preflight script (`bun run bachs:preflight`, `docs/integration-checklist.md`) are
the handoff artefacts. Two items still need the consumer's own account:

- **NGN-native partial refund** — the validation account settles in USD, so the
  NGN path could not be executed; test one ₦100 refund on the production account.
- **Subscription lifecycle** — products and listing are live-validated; a full
  checkout → renewal → cancel cycle is not.

## v1.0.0 Stable Release Criteria

- [x] **Bachs sandbox validated end to end** (2026-10-19): initialize → verify → real hosted-checkout payment → fetch → settlement-currency partial refund → payout destination → quote → payout → signed webhook delivery. See `docs/bachs-sandbox-validation.md` and `bun run sandbox:e2e`
- [ ] Paystack test-mode validation of the RC15 mapper changes (`PAYSTACK_SECRET_KEY`): initialize → verify → refund → transfer. **Paused by owner decision (2026-10-19)** — the active integration target is Bachs + NGN.
- [ ] All consumer findings resolved with RC bumps
- [ ] CHANGELOG complete through final version
- [ ] `verify-build.sh` + `npm pack --dry-run` clean
- [ ] v1.0.0 published to public npm + `git tag v1.0.0`

## v2 Preview (no timeline)

- Provider packages split (`@theengineerscanvas/payment-paystack`, `-stripe`)
- IP allowlisting for webhooks
- Pluggable retry with backoff, circuit breaker
- Outbox event bus, parallel event handlers
