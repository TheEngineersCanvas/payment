# Project Memory: Current State

**Last updated:** 2026-10-17

---

## Current Sprint

v0.1.0-RC14 — Phase 7.5: review hardening + test depth (batches 3 and 4)

## Completed Features

- [x] Phase 1–5: Foundation, Paystack adapter, refunds, quality hardening, NestJS adapter
- [x] Phase 6.1–6.3 (RC3–RC5): fees/netAmount/accessCode, correlation IDs, fromEnv, transfers domain, mocks + DX
- [x] Release prep (RC6), consumer SDK changes (RC7), Currency runtime export fix (RC8), Currency constants + doc truth (RC9)
- [x] **Phase 7.1 — Bachs provider core (RC10):** checkout sessions, payments, refunds, payouts, webhooks (V2 + rotation), exact money conversion
- [x] **Phase 7.2 — subscriptions & catalog (RC11):** provider-agnostic products/subscriptions/customers facades, catalog checkouts, portal sessions
- [x] **Phase 7.3 — agent readiness (RC12):** `llms.txt`, generated `public-api.json` (+ drift test), agent cookbook shipped in the tarball, Next.js examples for the full Bachs flow
- [x] **Phase 7.4 — review fixes (RC13):** per-condition exports (CJS TS consumers work), valid declarations under `skipLibCheck: false`, `Uint8Array` webhook bodies, docs corrected, `layer-boundaries` canary; CI workflow added
- [x] **Phase 7.5 — review hardening (RC14):** redirects not followed; `Retry-After` honoured (capped) with jittered backoff via a pure `retry-policy.ts`; real 403 status; array-aware log redaction; `typesVersions` for `./nestjs` (**attw fully green in all four modes**); Paystack existing-customer validation; rate-limit eviction; defaulted list queries; adapter/facade/guard contract tests; `bun run check:docs` in CI; coverage **86.8%** with thresholds raised to 80/70/80/80; 342 tests

## Current Feature

Phase 7.5 review hardening (COMPLETE) — all four review batches are implemented; `attw` and `publint` are clean and coverage thresholds were raised

## Next Planned Feature

1. **Live Bachs sandbox validation (Monday, blocked)** — harness ready: cloudflared tunnel, webhook endpoint created via API (capturing `whsec_`), product → catalog checkout → real delivery → verify → partial/full refund → payout → subscription lifecycle → portal. Needs an `sk_sandbox_...` key plus confirmation of the subscription/trial/payout feature flags.
2. **Optional follow-ups** — direct tests for the four thin use-cases (#37); decide on `sideEffects` with an allowlist; adopt or decline the remaining publint suggestion.
3. **v1.0.0 gate** — end-to-end sandbox validation for every provider.

## Known Blockers

- Bachs sandbox access is unavailable until the team fixes it (expected Monday 2026-10-19). The provider key used for the earlier live attempt was revoked by the owner.

## Current Status

- **Build:** clean ESM + CJS + `.d.ts` + `.d.cts`
- **Types:** `tsc --noEmit` passes; CJS and ESM `node16` consumers typecheck clean with `skipLibCheck: false`
- **Tests:** **342 pass** (6 key-gated integration tests skipped) across 34 files + 2 dist smoke tests
- **Docs checker:** `bun run check:docs` — 100 snippets compiled, 0 API misuse (in CI)
- **Coverage:** 86.82% statements / 75.8% branches / 86.7% functions; thresholds 80/70/80/80
- **Packaging:** `attw` 🟢 for node10 / node16-CJS / node16-ESM / bundler on `.`, `./nestjs`, `./package.json`; `publint` clean apart from the `sideEffects` suggestion
- **Lint:** 0 errors; architectural enforcement via `tests/contract/layer-boundaries.spec.ts` (the ESLint boundaries rule remains inert — debt #31)
- **Dependencies:** zero runtime dependencies; no new devDependencies added during the review
- **Docs:** 15 documentation files + agent artifacts shipped + 5 examples
- **Version:** 0.1.0-RC14
