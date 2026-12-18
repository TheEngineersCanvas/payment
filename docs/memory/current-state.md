# Project Memory: Current State

**Last updated:** 2026-12-18

---

## Current Sprint

v0.1.0-rc.17 — typed Bachs refund and dispute webhook data

## Completed Features

- [x] Phase 1–5: Foundation, Paystack adapter, refunds, quality hardening, NestJS adapter
- [x] Phase 6.1–6.3 (RC3–RC5): fees/netAmount/accessCode, correlation IDs, fromEnv, transfers domain, mocks + DX
- [x] Release prep (RC6), consumer SDK changes (RC7), Currency runtime export fix (RC8), Currency constants + doc truth (RC9)
- [x] **Phase 7.1 — Bachs provider core (RC10)**, **7.2 subscriptions & catalog (RC11)**, **7.3 agent readiness (RC12)**, **7.4 review fixes (RC13)**, **7.5 review hardening (RC14)**
- [x] **Adoption-readiness pass (RC15):** vendor-contract correctness (Paystack transfer/refund field names and recipient objects, webhook content-hash ids, `refund.processing`, bank pagination/country), Money-correct refunds (settlement currency for Bachs, currency forwarded on Paystack, `PaymentRequest` amount XOR products, optional `Payment.amount`, three-decimal rejection), payout capabilities (recipient enrichment, cross-currency quotes, destination kinds/status, local reference + currency validation), error semantics (`mapMapperError`, `VerificationError` 422/non-retryable, Bachs mapping inside the Result contract), configuration honesty (`retry`/`http` applied, HTTPS opt-out flag, mock first-colon matching), and adoption docs (Apache-2.0, honest provider status, GitHub Packages install, complete error table). Tests **375** (was 342)
- [x] **Public npm distribution (RC16):** lowercase scope `@theengineerscanvas/payment`, ordering-safe `0.1.0-rc.N` versions, `publishConfig.access: public`, tag-driven release workflow, and install docs that no longer require a GitHub token. **`0.1.0-rc.16` is published on npm** with `latest` and `next` pointing at it.
- [x] **Typed refund/dispute webhook data (RC17):** verified Bachs refund events expose `event.refund` (`RefundWebhook`, with `amount` only when the payload carries an explicit currency), disputes expose `event.dispute` (`Dispute` with `Money`, `inquiry`, terminal statuses and deadline snapshot), and `dispute.won` / `dispute.lost` are normalised alongside `created` / `updated`. Live refund fixture plus labelled documented dispute fixtures. No hidden provider calls. **`0.1.0-rc.17` is published on npm** and clean-room CJS/ESM installs pass.

## Current Feature

**Typed Bachs webhook projections are complete for RC17.** `WebhookEvent.refund` and
`WebhookEvent.dispute` keep raw `payload`/`raw` verbatim and fail safe by omitting the typed
projection when a verified payload has missing core fields or an unrepresentable currency.
Refund webhooks omit currency and lifetime timestamps, so the existing `Refund` entity cannot be
built without guessing; `RefundWebhook` is the honest projection. Disputes use the published
contract because the sandbox has no disputes and `bachs trigger` cannot emit them.

**Live validation (2026-10-19 / 2026-12-18):** `bun run sandbox:e2e` passed 15/15 steps against
`sandbox-api.bachs.io`. The earlier run found the XOF/XAF 100× money bug and webhook REST-shape
drift; the RC17 work captured a real sandbox `refund.created` through the event-history API and
confirmed it omits currency and lifetime timestamps. Details and the runbook:
`docs/bachs-sandbox-validation.md` and `docs/progress/task-025-typed-webhook-refunds-disputes.md`.

## Next Planned Feature

1. **RC17 follow-up** — optionally advance the npm `next` tag to `0.1.0-rc.17`; `latest` already points there, while `next` still points at RC16 (changing a dist-tag requires npm OTP).
2. **Consumer integration (Bachs + NGN, Next.js)** — install the exact published version, run `bachs:preflight` with the live key, register the webhook endpoint, then follow the go-live sequence in `docs/integration-checklist.md`. Two items need their account: one NGN-native partial refund (debt #41) and a subscription lifecycle cycle (debt #42).
3. **Dispute follow-ups** — replace documented fixtures with a real capture when available (debt #44), and add a dispute read operation for moving evidence deadlines (debt #45).
4. **Paystack test-mode validation (paused)** — the RC15 mapper changes are covered by vendor-copied fixtures, not a live run. Needs `PAYSTACK_SECRET_KEY`.
5. **v1.0.0 gate** — Bachs: ✅ validated (NGN-native refund and subscription cycle pending the consumer account). Paystack: paused.

## Known Blockers

- Paystack test mode needs a key to close the remaining half of the v1.0.0 gate.
- A real dispute capture cannot be produced on the current sandbox account until a card payment is actually disputed.

## Current Status

- **Build:** clean ESM + CJS + `.d.ts` + `.d.cts`
- **Types:** `bun run check-types` passes including examples; CJS and ESM `node16` consumers typecheck clean with `skipLibCheck: false`
- **Tests:** **409 pass** (38 skipped: 32 Bachs sandbox, 1 refund-flow, 5 Paystack key-gated) across 36 files + dist smoke tests
- **Docs checker:** `bun run check:docs` — 104 snippets compiled, 0 API misuse
- **Packaging:** published on public npm as `@theengineerscanvas/payment@0.1.0-rc.17`; clean-room ESM/CJS installs report version `0.1.0-rc.17` and expose `isFinalDisputeStatus` / `RefundWebhook`; `attw` 🟢 for node10 / node16-CJS / node16-ESM / bundler on `.`, `./nestjs`, `./package.json`; `publint` clean apart from the `sideEffects` suggestion
- **Release:** `latest` points at `0.1.0-rc.17`; `next` still points at `0.1.0-rc.16` because the rerun found rc17 already published, so the workflow publish step was skipped. Advance `next` separately with `npm dist-tag add @theengineerscanvas/payment@0.1.0-rc.17 next` (requires OTP).
- **Lint:** 0 errors; architecture enforced by `tests/contract/layer-boundaries.spec.ts` (ESLint boundaries rule still inert — debt #31)
- **CI:** Node 18/20/22 runtime matrix + quality + package audit; the package job builds before `attw`/`publint`, and integration tests have a 10 s timeout
- **Dependencies:** zero runtime dependencies
- **Docs:** 15 documentation files + agent artifacts shipped + 5 examples
- **Version:** 0.1.0-rc.17
- **Breaking changes:** none in RC17. RC16 changed the npm scope to lowercase `@theengineerscanvas/payment`; RC15 changes remain (`PaymentRequest` union, optional `Payment.amount`, optional `InitiateTransferInput.amount`, `VerificationError` 422/non-retryable, HTTPS-only base URLs).
