# Project Memory: Current State

**Last updated:** 2026-08-04

---

## Current Sprint

v0.1.0-RC9 — `Currency` enum constants + branded-type doc truth (Kotya ambiguity follow-up)

## Completed Features

- [x] Phase 1–5: Foundation, Paystack adapter, refunds, quality hardening, NestJS adapter
- [x] Phase 6.1 (v0.1.0-RC3): Payment.fees, Payment.netAmount, Payment.accessCode; correlation IDs; fromEnv() provider-native fallback; NestJS webhookPath + logging
- [x] Phase 6.2 (v0.1.0-RC4): Transfers domain — Transfer, TransferRecipient, TransferStatus, BankCode; 4 transfer events; 6 use cases; TransferService; Paystack adapter; webhook mapper fix; 17 new tests
- [x] Phase 6.3 (v0.1.0-RC5): MockHttpClient + createMockClient() exported for consumer integration testing; NestJS throttler example (examples/nestjs/throttled-webhook.ts); README testing section + throttler docs; migration-guide.md "Testing with Mocks" section; contract test updated
- [x] Release prep (v0.1.0-RC6): Apache-2.0 license (LICENSE file shipped in tarball); CHANGELOG backfilled with RC2–RC5 + NestJS adapter entries; docs/roadmap/ created
- [x] Consumer SDK changes (v0.1.0-RC7): ResolveAccountResult gains accountNumber + optional bankId; Transfer gains transferCode; DEFAULT_WEBHOOK_PATH renamed to webhooks/payment (breaking); built-in zero-dep WebhookRateLimitGuard via rateLimit option (off by default)
- [x] Currency runtime export fix (v0.1.0-RC8): `export type { Currency }` → `export { Currency }` — CJS `require().Currency` was `undefined` (Kotya TD #20); contract test uses `Currency("NGN")` as value; dist smoke tests (`bun run test:dist`) guard built artifacts
- [x] Currency enum constants + doc truth (v0.1.0-RC9): `Currency.NGN`/`GHS`/`ZAR`/`KES`/`USD`/`EUR`/`GBP` constants merged onto the validator via namespace; `docs/public-api.md` Currency/Provider/PaymentReference/MinorUnits blocks corrected from fictional `__brand` shapes to real declarations

## Current Feature

Currency enum constants + doc truth (COMPLETE) — SDK ready for Kotya integration

## Next Planned Feature

**Kotya consumer validation (gate before v1.0.0).** Integrate `@TheEngineersCanvas/payment` into the Kotya app, test payments/refunds/transfers/webhooks end-to-end (Paystack test mode), fix any SDK issues found via RC bumps, and only then cut v1.0.0.

## Known Blockers

None.

## Current Status

- **Build:** `tsup` produces clean ESM + CJS + .d.ts (no src/ leaks)
- **Types:** `tsc --noEmit` passes (0 errors)
- **Tests:** 150 unit/contract/integration tests pass (CI-safe) + 2 dist smoke tests via `bun run test:dist`
- **Lint:** ESLint passes (0 errors, 0 warnings) with boundary enforcement
- **Coverage:** `@vitest/coverage-v8` with thresholds (65% statements, 60% branches, 65% functions, 65% lines)
- **Dependencies:** Zero runtime dependencies, zero npm packages in `dependencies`
- **License:** Apache-2.0 (LICENSE file shipped in tarball)
- **Docs:** 10 documentation files + 5 examples + contract test for public API surface
- **Version:** 0.1.0-RC9
