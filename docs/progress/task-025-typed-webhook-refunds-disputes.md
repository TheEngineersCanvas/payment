# Task 025 — Typed refund and dispute webhook data

- **Date:** 2026-12-18
- **Status:** Complete

## Objective

Stop consumers from reinterpreting raw Bachs refund and dispute webhook payloads. Verified events
should carry typed data alongside the unchanged provider payload, without moving reconciliation,
wallet-credit or reversal rules into the SDK.

## Summary

- Added `RefundWebhook` and attached it as `WebhookEvent.refund` for verified Bachs
  `refund.created`, `refund.paid` and `refund.failed` deliveries.
- Added the `Dispute` domain model and `DisputeStatus`, attached as `WebhookEvent.dispute` for
  `dispute.created`, `dispute.updated`, `dispute.won` and `dispute.lost`.
- Normalised `dispute.won` and `dispute.lost` (previously `unknown`). `closed` and `prevented`
  arrive through `dispute.updated`; `dispute.alert.created` remains out of scope and `unknown`.
- Preserved `payload` and `raw` verbatim. Mapping is local and offline; an invalid or incomplete
  payload never rejects a signature-verified webhook.
- Added a real sandbox `refund.created` fixture from the event-history API and documented dispute
  fixtures from Bachs' published event examples.
- Deferred payment fee-bearer and settlement lookup changes; no extra calls were added to
  `verify()` or `fetch()`.

## Files Changed

- `src/domain/refund/refund-webhook.ts` — webhook-safe refund projection.
- `src/domain/dispute/dispute.ts`, `src/domain/dispute/dispute-status.ts` — minimal dispute model
  and terminal-state helper.
- `src/domain/webhook/webhook-event.ts` — optional typed `refund` and `dispute` fields.
- `src/infrastructure/providers/bachs/bachs-mapper.ts` — Bachs refund/dispute mapping and
  `dispute.won` / `dispute.lost` normalisation.
- `src/public-api/index.ts` — public type and helper exports.
- `src/infrastructure/providers/bachs/bachs-mapper.test.ts`,
  `src/infrastructure/providers/bachs/bachs-webhook.test.ts`,
  `src/domain/dispute/dispute-status.test.ts`, `tests/contract/public-api.spec.ts` — coverage.
- `scripts/generate-public-api-manifest.ts`, `public-api.json` — event manifest.
- `tests/fixtures/bachs-webhook-refund.created.json` and
  `tests/fixtures/bachs-webhook-dispute-{created,updated,won,lost}.json`, plus provenance in
  `tests/fixtures/README.md`.
- Documentation: `docs/bachs-guide.md`, `docs/agents/cookbook.md`, `docs/public-api.md`,
  `docs/integration-checklist.md`, `llms.txt`, `CHANGELOG.md`.
- Release metadata: `package.json`, `src/public-api/version.ts`, `docs/memory/*`.

## Design Decisions

1. **Refund webhooks cannot fill the existing `Refund` entity.** The live sandbox capture and the
   published example both omit currency and lifetime timestamps. Building `Refund.amount: Money`
   would require guessing a currency or making a hidden provider request. `RefundWebhook` exposes
   everything the event proves; `amount` is optional and appears only if an explicit currency is
   present in the payload. It is never inferred from the charge or defaulted to USD.
2. **Disputes use the published contract because no live sample is available.** The sandbox
   account has zero disputes and `bachs trigger` cannot emit `dispute.*`. The four fixtures are
   labelled documented samples, not live captures.
3. **Statuses fail safe.** Unknown refund statuses map to non-final `processing` with
   `providerStatus`; unknown dispute statuses use `{ kind: "unknown", providerStatus }` and are not
   terminal. `isFinalDisputeStatus` is true only for `won`, `lost`, `closed` and `prevented`.
4. **Inquiry state is part of the model.** Bachs documents that an inquiry may move no money and
   does not count toward the dispute rate, so collapsing it into a normal dispute would be unsafe.
5. **Deadline is a snapshot.** Bachs can move `responseDeadlineAt` without another webhook and
   evidence submission does not send `dispute.updated`; the JSDoc and guide say to re-read before
   relying on it.

## API Changes

- `WebhookEvent.refund?: RefundWebhook`
- `WebhookEvent.dispute?: Dispute`
- New exports: `RefundWebhook`, `Dispute`, `DisputeStatus`, `DisputeStatusKind`,
  `isFinalDisputeStatus`.
- `normalizeBachsWebhookType("dispute.won")` and `normalizeBachsWebhookType("dispute.lost")` now
  return their own names instead of `"unknown"`.

No methods or required fields changed. `refunds`, `payments`, `verify()` and `fetch()` keep their
existing behaviour and call counts.

## Database Changes

None. The SDK remains stateless.

## Security Review

- Typed mapping runs only after signature and replay verification. Raw bodies are still mandatory.
- No secrets, webhook signing values or real customer PII are committed in the new fixtures; tests
  re-sign bodies locally.
- Payload interpretation is defensive: no code execution, no dynamic field access beyond fixed
  names, and malformed values are dropped rather than thrown.
- A verified but malformed payload cannot cause an infinite delivery retry loop by rejecting the
  event; it is accepted with raw data intact and no typed projection.
- No network calls, state mutation, wallet credit or reversal logic were added.

## Testing Guide

Automated:

```bash
bun run check-types
bun run lint
bun run test
bun run check:docs
bun run verify
```

Covered cases include the real refund capture without a currency, explicit-currency Money parsing,
paid/failed fallbacks, unknown statuses, unrepresentable crypto currencies, missing identity
fields, all four documented dispute events, NGN amounts, `closed`/`prevented`, inquiry preservation,
a minimal filed payload, extra fields, missing required fields, and `dispute.alert.created`
remaining `unknown`.

Manual verification against the sandbox event history:

1. Create a small partial refund on a paid sandbox charge.
2. Fetch `GET /v1/webhooks/events?limit=5`, then `GET /v1/webhooks/events/{event_id}`.
3. Confirm the delivered `data` has no `currency` and that `event.refund` still maps id, status,
   payment id, reason and reference without an `amount`.
4. A real dispute delivery cannot be produced on the current sandbox account; replace the
   documented fixtures only when a real card dispute is available.

## Release Verification

- Published on npm as `@theengineerscanvas/payment@0.1.0-rc.17`.
- Clean-room install reports `VERSION = "0.1.0-rc.17"` in CJS and ESM; both entry points expose
  `isFinalDisputeStatus`, and the published declarations include `RefundWebhook`.
- `attw` is green for node10 / node16-CJS / node16-ESM / bundler across `.`, `./nestjs` and
  `./package.json`; `publint` reports only the existing `sideEffects` suggestion.
- npm `latest` points at RC17. `next` still points at RC16; moving a dist-tag requires an npm OTP,
  so advancing it is a one-command follow-up.

## Risks

- Bachs may change the documented dispute payload shape before a live capture exists. The mapper
  is field-tolerant and fails safe, but the four fixtures remain documented-contract coverage only.
- The dispute deadline and evidence-state limitations mean webhook state alone is insufficient for
  a full evidence workflow.

## Future Improvements

- Add a dispute read operation so consumers can refresh a moved `responseDeadlineAt` (debt #45).
- Replace documented dispute fixtures with a real sandbox/production capture when one is available
  (debt #44).
- Revisit fee-bearer and settlement figures on payment lookup only when a concrete consumer use
  case requires them.

## Related Tasks

- Task 021 — Bachs sandbox validation (webhook capture and provider quirks).
- Task 022 — production integration handoff (initial raw webhook guidance).

## Suggested Git Commit

`feat(webhooks): add typed Bachs refund and dispute data`
