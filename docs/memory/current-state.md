# Project Memory: Current State

**Last updated:** 2026-12-26

---

## Current Sprint

v0.1.0-rc.18 — first-class Bachs "Pay with OPay" support (`NGN_OPAY`)

## Completed Features

- [x] Phase 1–5: Foundation, Paystack adapter, refunds, quality hardening, NestJS adapter
- [x] Phase 6.1–6.3 (RC3–RC5): fees/netAmount/accessCode, correlation IDs, fromEnv, transfers domain, mocks + DX
- [x] Release prep (RC6), consumer SDK changes (RC7), Currency runtime export fix (RC8), Currency constants + doc truth (RC9)
- [x] **Phase 7.1 — Bachs provider core (RC10)**, **7.2 subscriptions & catalog (RC11)**, **7.3 agent readiness (RC12)**, **7.4 review fixes (RC13)**, **7.5 review hardening (RC14)**
- [x] **Adoption-readiness pass (RC15):** vendor-contract correctness, Money-correct refunds, payout capabilities, error semantics, configuration honesty, and adoption docs. Tests 375
- [x] **Public npm distribution (RC16):** lowercase scope `@theengineerscanvas/payment`, ordering-safe `0.1.0-rc.N` versions, `publishConfig.access: public`, tag-driven release workflow, clean-room installs.
- [x] **Typed refund/dispute webhook data (RC17):** verified Bachs refund events expose `event.refund`, disputes expose `event.dispute`, terminal dispute statuses and live/document fixtures. **`0.1.0-rc.17` is published on npm.**
- [x] **Bachs Pay with OPay (RC18):** `"opay"` is in `PaymentChannel` and Bachs `supportedChannels`; NGN requests send `NGN_OPAY`, combined channels stay explicit, reverse mapping covers `OPAY`/`NGN_OPAY`/`*_OPAY`/`{ type: "ngn_opay" }`, and explicit OPay requests fail closed with `ValidationError` before any Bachs call on non-NGN, catalog/no-currency or unmappable cases. Preflight reports `NGN_OPAY` and supports `--require-opay`. **`0.1.0-rc.18` is published on npm under `next`** and clean-room CJS/ESM installs pass.

## Current Feature

**Bachs Pay with OPay is complete and published for RC18.** OPay is the only fail-closed
checkout channel; other channels retain best-effort corridor mapping and existing fallback
behaviour. OPay payments cannot be refunded through Bachs, and this is documented rather
than enforced locally. Preflight keeps OPay optional unless `--require-opay` is passed.

## Next Planned Feature

1. **Consumer integration (Bachs + NGN, Next.js)** — install the exact published `0.1.0-rc.18`, run `bachs:preflight` with the live key (add `--require-opay` when launching OPay), register the webhook endpoint, then follow the go-live sequence in `docs/integration-checklist.md`.
2. **Dispute follow-ups** — replace documented fixtures with a real capture when available (debt #44), and add a dispute read operation for moving evidence deadlines (debt #45).
3. **Paystack test-mode validation (paused)** — needs `PAYSTACK_SECRET_KEY`.
4. **v1.0.0 gate** — Bachs: live account confirmation for NGN-native refund/subscription cycle and OPay checkout; Paystack paused.

## Known Blockers

- Paystack test mode needs a key to close the remaining half of the v1.0.0 gate.
- A real dispute capture cannot be produced on the current sandbox account until a card payment is actually disputed.
- Live OPay checkout validation requires `NGN_OPAY` enabled on the merchant account.

## Current Status

- **Build:** clean ESM + CJS + `.d.ts` + `.d.cts`
- **Types:** `bun run check-types` passes including examples; CJS and ESM `node16` consumers typecheck clean with `skipLibCheck: false`
- **Tests:** **427 pass** (38 skipped: 32 Bachs sandbox, 1 refund-flow, 5 Paystack key-gated) across 38 files + dist smoke tests
- **Docs checker:** `bun run check:docs` — 104 snippets compiled, 0 API misuse
- **Packaging:** published on public npm as `@theengineerscanvas/payment@0.1.0-rc.18`; clean-room CJS/ESM installs report version `0.1.0-rc.18` and Bachs `opay` capability; `attw` 🟢 for node10 / node16-CJS / node16-ESM / bundler; `publint` clean apart from the `sideEffects` suggestion
- **Release:** `latest` points at `0.1.0-rc.17`; `next` points at `0.1.0-rc.18`. Published by successful Release workflow run `51957200357` for tag `v0.1.0-rc.18` (`7820e94`).
- **Lint:** 0 errors; architecture enforced by `tests/contract/layer-boundaries.spec.ts` (ESLint boundaries rule still inert — debt #31)
- **CI:** Node 18/20/22 runtime matrix + quality + package audit
- **Dependencies:** zero runtime dependencies
- **Docs:** active install docs and guides updated for RC18; agent artifacts shipped
- **Version:** 0.1.0-rc.18
- **Breaking changes:** none in RC18. RC16 changed the npm scope to lowercase `@theengineerscanvas/payment`; RC15 changes remain (`PaymentRequest` union, optional `Payment.amount`, optional `InitiateTransferInput.amount`, `VerificationError` 422/non-retryable, HTTPS-only base URLs).
