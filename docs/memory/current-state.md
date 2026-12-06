# Project Memory: Current State

**Last updated:** 2026-12-06

---

## Current Sprint

v0.1.0-rc.16 — public npm distribution + production integration readiness (Bachs + NGN + Next.js)

## Completed Features

- [x] Phase 1–5: Foundation, Paystack adapter, refunds, quality hardening, NestJS adapter
- [x] Phase 6.1–6.3 (RC3–RC5): fees/netAmount/accessCode, correlation IDs, fromEnv, transfers domain, mocks + DX
- [x] Release prep (RC6), consumer SDK changes (RC7), Currency runtime export fix (RC8), Currency constants + doc truth (RC9)
- [x] **Phase 7.1 — Bachs provider core (RC10)**, **7.2 subscriptions & catalog (RC11)**, **7.3 agent readiness (RC12)**, **7.4 review fixes (RC13)**, **7.5 review hardening (RC14)**
- [x] **Adoption-readiness pass (RC15):** vendor-contract correctness (Paystack transfer/refund field names and recipient objects, webhook content-hash ids, `refund.processing`, bank pagination/country), Money-correct refunds (settlement currency for Bachs, currency forwarded on Paystack, `PaymentRequest` amount XOR products, optional `Payment.amount`, three-decimal rejection), payout capabilities (recipient enrichment, cross-currency quotes, destination kinds/status, local reference + currency validation), error semantics (`mapMapperError`, `VerificationError` 422/non-retryable, Bachs mapping inside the Result contract), configuration honesty (`retry`/`http` applied, HTTPS opt-out flag, mock first-colon matching), and adoption docs (Apache-2.0, honest provider status, GitHub Packages install, complete error table). Tests **375** (was 342)
- [x] **Public npm distribution (RC16):** lowercase scope `@theengineerscanvas/payment`, ordering-safe `0.1.0-rc.N` versions, `publishConfig.access: public`, tag-driven release workflow, and install docs that no longer require a GitHub token. **`0.1.0-rc.16` is published on npm** with `latest` and `next` pointing at it.

## Current Feature

**Production integration handoff for a Next.js app on Bachs + Naira.** `bun run
bachs:preflight` checks the consumer's account end to end (key/host, NGN
acceptance and collection methods, balance/settlement currency, webhook secret
and event subscriptions, capabilities, bank list), and
`docs/integration-checklist.md` is the closed checklist for the project.
Paystack is paused by owner decision; the active target is Bachs only.

RC16 code is complete and green (`bun check-types` incl. examples, `bun run lint`, `bun run test`, `bun run test:sandbox` against the live sandbox, `bun run check:docs`, `bun run verify`). **`@theengineerscanvas/payment@0.1.0-rc.16` is published on npm**; both `latest` and `next` resolve to it, and clean-room CJS and ESM installs pass.

**Live validation (2026-10-19):** `bun run sandbox:e2e` passed 15/15 steps against `sandbox-api.bachs.io` — initialize → verify → real browser payment → fetch → settlement-currency partial refund → payout destination → quote → payout → signed webhook. The run found a **live money bug**: Bachs stores two decimals for XOF/XAF (ISO says zero), so the SDK had been sending those amounts at 1/100; fixed and pinned by a regression test. Details and the runbook: `docs/bachs-sandbox-validation.md`.

## Next Planned Feature

1. **Finish the RC16 release** — commit the release changes and tag `v0.1.0-rc.16`; the npm artifact and both dist-tags are live.
2. **Consumer integration (Bachs + NGN, Next.js)** — install the exact published version, run `bachs:preflight` with the live key, register the webhook endpoint, then follow the go-live sequence in `docs/integration-checklist.md`. Two items need their account: one NGN-native partial refund (debt #41) and a subscription lifecycle cycle (debt #42).
3. **Paystack test-mode validation (paused)** — the RC15 mapper changes are covered by vendor-copied fixtures, not a live run. Needs `PAYSTACK_SECRET_KEY`.
4. **Optional follow-ups** — schedule `test:sandbox`; direct tests for the four thin use-cases (#37); decide on `sideEffects`; adopt or decline the remaining publint suggestion; `HttpRequest.provider` for shared custom clients.
5. **v1.0.0 gate** — Bachs: ✅ validated (NGN-native refund and subscription cycle pending the consumer account). Paystack: paused.

## Known Blockers

- Paystack test mode needs a key to close the remaining half of the v1.0.0 gate.

## Current Status

- **Build:** clean ESM + CJS + `.d.ts` + `.d.cts`
- **Types:** `tsc --noEmit` passes on a clean checkout (examples resolve to the source barrels, so no prebuilt `dist/` is needed); CJS and ESM `node16` consumers typecheck clean with `skipLibCheck: false`
- **Tests:** **384 pass** (38 skipped: 32 Bachs sandbox, 1 refund-flow, 5 Paystack key-gated) across 35 files + dist smoke tests; **32 live Bachs sandbox assertions** pass with `BACHS_SECRET_KEY`
- **Docs checker:** `bun run check:docs` — 101 snippets compiled, 0 API misuse (in CI)
- **Packaging:** published on public npm as `@theengineerscanvas/payment@0.1.0-rc.16`; `attw` 🟢 for node10 / node16-CJS / node16-ESM / bundler on `.`, `./nestjs`, `./package.json`; `publint` clean apart from the `sideEffects` suggestion
- **Release:** `latest` and `next` both point at `0.1.0-rc.16`. Future `v*` tags publish through the release workflow with provenance.
- **Lint:** 0 errors; architecture enforced by `tests/contract/layer-boundaries.spec.ts` (ESLint boundaries rule still inert — debt #31)
- **CI:** Node 18/20/22 runtime matrix + quality + package audit; the package job builds before `attw`/`publint`, and integration tests have a 10 s timeout
- **Dependencies:** zero runtime dependencies
- **Docs:** 14 documentation files + agent artifacts shipped + 5 examples
- **Version:** 0.1.0-rc.16
- **Breaking changes taken in RC16:** the npm scope changed from `@TheEngineersCanvas/payment` to `@theengineerscanvas/payment`, so consumer import specifiers must change. RC15 breaking changes remain: `PaymentRequest` is a discriminated union, `Payment.amount` is optional, `InitiateTransferInput.amount` is optional, `VerificationError` is 422/non-retryable, `http://` base URLs throw `ConfigurationError` at construction.
