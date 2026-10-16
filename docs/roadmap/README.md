# Roadmap

## Completed

| Phase | Version | Feature | Status |
|-------|---------|---------|--------|
| 1 | — | Skeleton: folder structure, type system, error hierarchy, branded primitives, `Result<T,E>` | ✅ |
| 2 | — | Paystack provider end-to-end: `createPaymentClient`, payment lifecycle, webhooks, refunds, event system | ✅ |
| 3 | — | Webhooks + refunds hardening: real HMAC verification, `parseWebhook`, `refundPayment`, `RefundService.fetch` | ✅ |
| 4 | — | Polish & release prep: ESLint boundaries, coverage, docs, examples, publish scripts | ✅ |
| 5 | — | NestJS adapter (`@TheEngineersCanvas/payment/nestjs`) | ✅ |
| 6.1 | v0.1.0-RC3 | SDK polish: `fees`/`netAmount`/`accessCode`, correlation IDs, `fromEnv()` fallback, NestJS `webhookPath` | ✅ |
| 6.2 | v0.1.0-RC4 | Transfers domain: `client.transfers` (6 methods), 4 transfer events, Paystack adapter, webhook fix | ✅ |
| 6.3 | v0.1.0-RC5 | DX: `createMockClient` + `MockHttpClient`, throttler example, testing guide | ✅ |
| Release prep | v0.1.0-RC6 | Apache-2.0 license, CHANGELOG backfill | ✅ |
| Consumer SDK changes | v0.1.0-RC7 | Webhook rate limiting (built-in), default path → `webhooks/payment`, `ResolveAccountResult` + `bankId`, `Transfer.transferCode` | ✅ |
| Consumer-found bugfix | v0.1.0-RC8 | `Currency` now a runtime export (was type-only → CJS `require().Currency` = `undefined`, Kotya TD #20); dist smoke tests | ✅ |
| Currency ergonomics | v0.1.0-RC9 | `Currency.NGN` enum constants + validator namespace; docs branded-type blocks corrected (Currency/Provider/PaymentReference/MinorUnits) | ✅ |
| **7.1 Bachs provider core** | **v0.1.0-RC10** | **Bachs adapter: hosted checkout sessions, payments, refunds, HMAC-SHA256 webhook verification (`X-Bachs-Signature-V2` + rotation), payouts, bank reference, exact minor-units ⇄ decimal-string money, sandbox routing by key prefix** | ✅ |

## In Progress

### Phase 7 — Bachs Provider (parallel to the Kotya gate)

| Sub-phase | Version | Feature | Status |
|-----------|---------|---------|--------|
| 7.1 | v0.1.0-RC10 | Bachs provider core: payments, refunds, webhooks, payouts | ✅ |
| 7.2 | v0.1.0-RC11 | Subscriptions & catalog: products, subscriptions, customers, portal sessions, provider-agnostic facades, `UnsupportedProviderError` | ⬜ |
| 7.3 | v0.1.0-RC12 | Next.js examples (hosted + overlay checkout, webhook route, portal), Bachs cookbook for AI agents, generated `public-api.json`, root `llms.txt` | ⬜ |

Phase 7 is additive and runs in parallel with the Kotya validation gate below; it does not change the v1.0.0 criteria.

## Next: Kotya Consumer Validation (GATE before v1.0.0)

The SDK must prove itself in a real consumer application before any stable release.

1. **Integrate** `@TheEngineersCanvas/payment` into the Kotya app (via GitHub Packages or local tarball)
2. **Implement** Kotya's real payment flows: initialize/verify/list, refunds, transfers, webhooks
3. **Test**: unit/integration with `createMockClient()`, manual E2E against Paystack test mode, Node 18/20/22 + Bun, strict TypeScript
4. **Fix loop**: every issue found → SDK fix → RC bump (RC7, RC8, …) → reinstall in Kotya → re-test
5. **Gate**: Kotya integration fully passing = approval to cut v1.0.0

## v1.0.0 Stable Release Criteria

- [ ] Kotya integration + testing successful (the gate)
- [ ] All consumer findings resolved with RC bumps
- [ ] CHANGELOG complete through final version
- [ ] `verify-build.sh` + `npm pack --dry-run` clean
- [ ] v1.0.0 published to GitHub Packages + `git tag v1.0.0`

## v2 Preview (no timeline)

- Provider packages split (`@TheEngineersCanvas/payment-paystack`, `-stripe`)
- Customer management API
- Payment links / subscriptions / recurring billing
- IP allowlisting for webhooks
- Pluggable retry with backoff, circuit breaker
- Outbox event bus, parallel event handlers
