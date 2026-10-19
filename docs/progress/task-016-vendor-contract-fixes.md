# Task: Vendor-contract correctness — Paystack wire shapes, webhook identity, pagination (RC15)

**Date:** 2026-10-17

## Objective

Fix the data-integrity defects found in the adoption review: mappers reading field
names the providers do not send, refund/transfer payload-shape assumptions, webhook
event identity, and list pagination that silently dropped records.

## Summary

Every Paystack fixture and mapper was re-derived from the vendor's published samples
(https://paystack.com/docs/api/transfer/, /refund/, /miscellaneous/) and the Bachs
OpenAPI document. Three shipped defects disappeared with that:

1. Paystack transfers and recipients carried `Invalid Date` for every timestamp
   (the code read `created_at`/`updated_at`; the vendor sends `createdAt`/`updatedAt`).
2. `refunds.fetch(id)` produced `paymentId: "undefined"` (Fetch/List Refunds return
   `transaction` as a number; only Create Refund returns an object).
3. Every transfer `recipient` was `"[object Object]"` with `"unknown"` details
   (fetch/list embed the full recipient object; create returns a numeric id).

Alongside those: Paystack webhook events without a `data.id` collapsed to the literal
id `"undefined"` (dedupe by `event.id` silently dropped the second distinct event), so
ids now fall back to a SHA-256 content hash of the raw body; `refund.processing`
normalises to `refund.initiated` instead of `payment.unknown`; `otp` transfers report
`requiresAction`; bank lists paginate the documented cursor (Paystack) or require a
country (Bachs) instead of truncating or mislabelling; Bachs `limit` is clamped to the
provider maximum of 100 before the offset is computed.

## Files Changed

### New files

| File | Purpose |
|------|---------|
| `src/infrastructure/providers/paystack/paystack-primitives.ts` | Tolerant date/value readers (`createdAt`/`created_at`, never `Invalid Date`) |
| `src/infrastructure/providers/bachs/bachs-pagination.ts` | Shared `limit`/`offset` clamp for every Bachs list |
| `src/infrastructure/providers/paystack/paystack-transfer-mapper.test.ts` | Rewritten against vendor samples (camelCase timestamps, recipient objects) |
| `src/infrastructure/http/mock-http-client.test.ts` | Mock matching rules incl. the full-URL regression |
| `tests/fixtures/README.md` | Fixture provenance + the "copy, never idealise" rule |
| `tests/fixtures/paystack-refund-fetch.json` | Fetch Refund shape (numeric `transaction`) |

### Modified files

| File | Change |
|------|--------|
| `paystack-transfer-mapper.ts` | Recipient resolution (`resolveTransferRecipient`), tolerant timestamps, `fee_charged` → `Transfer.fee`, inactive-bank filter |
| `paystack-mapper.ts` | Refund `transaction` union, `providerStatus`, tolerant dates, content-hash event ids, `refund.processing`, `VerificationError` for verify/fetch rejections, negative-`netAmount` guard |
| `paystack-adapter.ts` | Passes the clock into mappers, bank cursor pagination, recipient lookup on `initiate`, `use_cursor` pagination |
| `paystack-webhook.ts` | Accepts the optional signature fallback, takes the clock |
| `bachs-adapter.ts` | Pagination clamp, country-required bank lists, payout enrichment, `mapMapperError` |
| `bachs-mapper.ts` | Payout `fee`/`totalDebited`/`sourceCurrency`, destination `status`/currency, charge-settlement mapper, `is_refundable` unchanged |
| `paystack-transfer-types.ts`, `paystack-types.ts`, `bachs-types.ts` | DTOs corrected to the vendor shapes (recipient union, camelCase timestamps, charge-status response) |

## Design Decisions

- **Read both spellings, never fabricate a date.** Paystack is inconsistent between
  endpoints for the same field, so readers accept both; a missing timestamp falls back
  through documented candidates and only then to the injected clock. A success status
  with no usable timestamp is a provider contract violation and is reported as such.
- **Fixture provenance is now a rule** (`tests/fixtures/README.md`): fixtures are copied
  from vendor documents/captures. This is the systemic fix for the whole class.
- **`transfer.recipient` honesty.** Fetch/list carry the object; create carries an id, so
  `initiate` performs a best-effort `GET /transferrecipient/{code}` and only falls back
  to a code-only stub (documented on `TransferRecipient`) when that fails.
- **Bank lists fail loudly rather than mislabel.** Bachs resolves banks by country and
  falls back to the platform's country; the SDK requires an explicit `country` when the
  currency does not identify one.

## API Changes

- `Transfer.fee`, `Transfer.totalDebited`, `Transfer.sourceCurrency` (additive).
- `TransferStatus.pending.requiresAction?: boolean` (additive).
- `TransferRecipient.status?` (additive).
- `TransferService.listBankCodes(currency, options?: { country })`,
  `resolveAccount({ …, country? })` (additive).
- `VerificationError` is now 422/non-retryable (breaking, pre-1.0).

## Database Changes

None — the SDK is stateless.

## Security Review

- No new surface: no new secrets, no new outbound host, URLs still built from the
  configured base URL with `encodeURIComponent` on ids.
- Webhook ids are now content-derived when the provider sends none, which makes
  app-side dedupe effective; signature verification is unchanged (HMAC over the raw
  body, timing-safe compare).
- `listBankCodes`/payout lookups only add GETs to the same provider host.

## Testing Guide

1. `bun run test` — 375 tests. New/updated coverage:
   - `paystack-mapper.test.ts`: Fetch Refund (numeric transaction), List Refunds
     (snake_case timestamps), `needs-attention`, content-hash ids, `refund.processing`.
   - `paystack-transfer-mapper.test.ts`: vendor-shaped transfers, `otp`/failed/reversed
     statuses, recipient object vs numeric id, `assertValidDates` on every mapped date.
   - `tests/contract/paystack-transfers.spec.ts`: bank cursor pagination (two pages),
     reference-shape rejection without a request, recipient enrichment, embedded list
     recipients.
   - `tests/contract/provider-contract.spec.ts`: fetch-refund fixture split (create vs
     fetch shapes), signature fallback.
2. Negative cases: `perPage: 200` clamps; Bachs `USD` bank list without a country
   returns `ValidationError`; Paystack `KES` bank recipient is refused locally.
3. `bun run check-types`, `bun run lint`, `bun run verify`.

## Risks

- Paystack's `fee_charged` is only mapped when it is a non-negative integer; a
  fractional fee is dropped rather than rounded (documented behaviour change).
- The content-hash event id differs from the resource id for events without `data.id`;
  consumers that persisted the old `"undefined"` value see a new id (that value was
  unusable anyway).
- Bachs bank lists for currencies without a mapped country now require `country`; a
  caller that relied on the platform default gets an actionable error instead of
  silently wrong labels.

## Future Improvements

- Add a key-gated sandbox contract test that refreshes these fixtures automatically.
- Consider a `refunds.list()` surface so Paystack refund reconciliation does not need
  an out-of-band lookup.

## Related Tasks

- `docs/memory/technical-debt.md` #22 (settlement), #24 (destination status), #25
  (Bachs customer id) — #22/#24 resolved in this batch.
- `task-014-review-fixes.md` (per-condition exports), `task-015-review-hardening.md`
  (HTTP policy).

## Suggested Git Commit

```
fix(paystack): read the documented wire shapes and stop fabricating transfer/refund data
```
