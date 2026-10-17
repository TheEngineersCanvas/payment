# Project Memory: Current State

**Last updated:** 2026-10-17

---

## Current Sprint

v0.1.0-RC13 — Phase 7.4: review fixes (published types, agent docs, boundary enforcement)

## Completed Features

- [x] Phase 1–5: Foundation, Paystack adapter, refunds, quality hardening, NestJS adapter
- [x] Phase 6.1–6.3 (RC3–RC5): fees/netAmount/accessCode, correlation IDs, fromEnv, transfers domain, mocks + DX
- [x] Release prep (RC6), consumer SDK changes (RC7), Currency runtime export fix (RC8), Currency constants + doc truth (RC9)
- [x] **Phase 7.1 — Bachs provider core (RC10):** full Bachs adapter (checkout sessions, payments, refunds with `is_refundable` pre-check, payouts via the transfers port, bank reference, account resolve); exact minor-units ⇄ decimal-string money; HMAC-SHA256 webhook verification (`X-Bachs-Signature-V2` + rotation, replay window); sandbox routing by key prefix; 85 tests
- [x] **Phase 7.2 — subscriptions & catalog (RC11):** provider-agnostic `client.products` / `client.subscriptions` / `client.customers` behind a `SubscriptionProvider` port with `UnsupportedProviderError`; catalog checkouts (`PaymentRequest.products`); Bachs products/subscriptions/customers/portal sessions; subscription events; 49 tests
- [x] **Phase 7.3 — agent readiness (RC12):** `llms.txt`, generated + drift-tested `public-api.json`, `docs/agents/cookbook.md` shipped in the tarball; Next.js examples for the full Bachs flow; 8 tests
- [x] **Phase 7.4 — review fixes (RC13):** per-condition `exports` (CJS TS consumers work again: attw 🟢 for `.` and `./nestjs`), valid declarations under `skipLibCheck: false` (`fromEnv` self-reference removed), public webhook types use `Uint8Array` (no `@types/node`), cookbook uses the published `http.on(...)`, duplicate internal MockHttpClient deleted, README transfers example fixed, `mapRefundResultToRefund` moved to `application/mappers/`, and `tests/contract/layer-boundaries.spec.ts` now enforces the architecture matrix (verified against an injected violation). CI workflow added (Node 18/20/22 matrix, quality gates, package checks)

## Current Feature

Phase 7.4 review fixes (COMPLETE) — batches 1 (artifact correctness) and 2 (architecture) of the review are implemented and verified

## Next Planned Feature

Two tracks, in order:

1. **Live Bachs sandbox validation (Monday)** — blocked on the team fixing sandbox access. The harness is ready: cloudflared tunnel, a webhook endpoint created via API (capturing `whsec_`), product → catalog checkout → real delivery → verify → partial/full refund → payout → subscription lifecycle → portal. Keys needed: `sk_sandbox_...` with payments/products/customers/payouts/webhooks scopes; confirm subscription/trial/payout feature flags.
2. **Review batches 3 + 4** — hardening (redirect policy, `Retry-After`, backoff jitter, array redaction, `typesVersions`, Paystack existing-customer validation, rate-limit eviction) and test depth (adapter paths, type-only files excluded from coverage, docs-snippet harness moved into the repo).

**Provider sandbox validation** remains the gate before v1.0.0.

## Known Blockers

- Bachs sandbox access is unavailable until the team fixes it (expected Monday 2026-10-19). The provider key used for the earlier live attempt was revoked by the owner.

## Current Status

- **Build:** `tsup` produces clean ESM + CJS + `.d.ts` + `.d.cts`
- **Types:** `tsc --noEmit` passes; CJS **and** ESM `node16` consumers typecheck clean with `skipLibCheck: false`
- **Tests:** 296 pass (6 key-gated integration tests skipped) across 29 files; + 2 dist smoke tests via `bun run test:dist`
- **Lint:** 0 errors (boundary enforcement now provided by the layer-boundaries contract test; the ESLint boundaries rule is inert — debt #31)
- **Coverage:** 75.1% statements (use-cases 63%, adapters 55–62% — debt #37)
- **Packaging:** `publint` clean (one `sideEffects` suggestion); `attw` 🟢 for node16-CJS/ESM/bundler; node10 fails only for `./nestjs` (debt #34)
- **Dependencies:** Zero runtime dependencies; no new devDependencies added during the audit
- **CI:** `.github/workflows/ci.yml` (uncommitted as of this writing)
- **Docs:** 14 documentation files + agent artifacts shipped + 5 examples
- **Version:** 0.1.0-RC13
