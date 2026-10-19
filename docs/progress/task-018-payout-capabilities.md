# Task: Payout capabilities — recipient honesty, cross-currency quotes, destination kinds (RC15)

**Date:** 2026-10-17

## Objective

Make the payout surface usable for a SaaS that pays out in more than one currency and
destination kind, and stop returned payout objects from carrying invented beneficiary
data.

## Summary

Bachs payouts carry only a destination **id**, so `fetch`/`initiate` now enrich the
recipient through `GET /v1/payouts/destinations/{id}` (best effort, never fatal), and
the code-only stub is documented on `TransferRecipient`. Cross-currency payouts became
expressible via `client.transfers.createQuote()` plus `InitiateTransferInput.quoteId`
(with `amount` XOR `quoteId` enforced locally); destination kinds via
`CreateRecipientInput.type`/`phoneNumber`/`mobileProvider`/`accountName`/`bankName`/
`scheme`/`routingNumber`/`sortCode`; and the review state via `TransferRecipient.status`.
`Transfer.fee`, `totalDebited`, and `sourceCurrency` expose the figures Bachs documents
for payout reconciliation.

On the Paystack side, recipient `type` is derived from the currency
(`nuban`/`ghipss`/`basa`/`mobile_money`) instead of being hard-coded to `nuban`, payout
references are validated locally against Paystack's 16-50/`[a-z0-9-_]` rule,
`accountReference` is forwarded for Kenyan MPESA, the transfer currency must match the
amount currency, and transfers the provider holds for OTP report
`requiresAction: true`.

Bachs channel restrictions are also honest now: the "cannot restrict to the requested
channels" warning was unreachable (`"payment_method_types" in body` was always true), so
an unmappable restriction was dropped silently. It now warns.

## Files Changed

| File | Change |
|------|--------|
| `src/application/ports/payment-provider.ts` | `CreateRecipientInput` fields, `InitiateTransferInput.quoteId`/`accountReference`, `TransferQuote`/`TransferQuoteInput`, optional `createTransferQuote` |
| `src/application/use-cases/create-transfer-quote.ts` | New use case (falls back to `UnsupportedProviderError`) |
| `src/application/services/transfer-service.ts` | `createQuote()` facade method + `listBankCodes(currency, options)` |
| `src/infrastructure/providers/bachs/bachs-adapter.ts` | Destination kinds/validation, payout quote creation, payout enrichment, XOR + reference-length validation, channel warning fix |
| `src/infrastructure/providers/bachs/bachs-mapper.ts` | Payout fee/totalDebited/sourceCurrency, destination status/currency |
| `src/infrastructure/providers/paystack/paystack-adapter.ts` | Recipient type derivation, reference validation, `account_reference`, recipient lookup |
| `src/infrastructure/providers/paystack/paystack-transfer-mapper.ts` | `resolveTransferRecipient`, `fee_charged` |
| `tests/contract/paystack-transfers.spec.ts`, `tests/contract/bachs-payouts.spec.ts` | New/updated coverage |

## Design Decisions

- **The domain speaks semantics, adapters speak provider dialects.** `type` is
  `"bank_account" | "mobile_money"`; Paystack maps it (plus the currency) to
  `nuban`/`ghipss`/`basa`, Bachs passes it through. Crypto wallets are not offered
  because `Currency` cannot represent an asset+network pair (debt #23).
- **Enrich, then fall back — never invent.** Paystack `initiate` and Bachs
  `fetch`/`initiate` look the destination up; on failure the caller gets the code with
  the documented `"unknown"` placeholders and a log line, not a silent lie. Bachs
  `list` keeps the stub (an N+1 lookup per row is worse than an accurate code).
- **Quotes are explicit.** `createQuote` is a separate call because the rate is locked
  by the provider; `amount` XOR `quoteId` mirrors the provider's own contract.
- **Validation is local and loud** for programmer errors (missing wallet phone number,
  malformed reference, mismatched currency) so nothing is sent that the provider would
  reject opaquely.

## API Changes

- Additive: `transfers.createQuote()`, `TransferQuote`, `quoteId`, `accountReference`,
  the destination fields above, `TransferRecipient.status`, `Transfer.fee`/
  `totalDebited`/`sourceCurrency`, `pending.requiresAction`.
- Behaviour: Paystack payout references must now satisfy the vendor rule (was sent
  through and rejected by the provider); `KES` bank recipients are refused locally with
  guidance; Bachs logs when a channel restriction cannot be expressed.

## Database Changes

None.

## Security Review

- Destination/payout lookups are GETs against the configured provider host with
  percent-encoded ids; no new credentials.
- Local validation removes a class of provider-side probing (malformed references and
  unsupported currency/type pairs never leave the process).
- No payout URL or destination detail is logged beyond ids and types.

## Testing Guide

1. `bun run test`:
   - `tests/contract/paystack-transfers.spec.ts`: type derivation per currency, `KES`
     bank recipient refused without a request, short reference refused without a
     request, recipient enrichment from `GET /transferrecipient/{code}`.
   - `tests/contract/bachs-payouts.spec.ts`: payout mapping with fee/totalDebited.
   - `src/infrastructure/providers/paystack/paystack-transfer-mapper.test.ts`:
     `otp` → `requiresAction`, fee mapping, recipient object/hint/stub.
2. Manual (sandbox): create a destination (`pending_review`), approve it, `createQuote`
   for a cross-currency payout, then `initiate({ quoteId })` and confirm the payout
   object exposes `fee`/`totalDebited` in `sourceCurrency`.
3. Negative: `initiate({ amount, quoteId })` throws `ValidationError`; `createRecipient`
   with `type: "mobile_money"` and no phone throws; Bachs bank list for `USD` without a
   country returns `ValidationError`.

## Risks

- The extra recipient/destination GET adds one request to `initiate` (Paystack) and
  `fetch` (Bachs).
- `listTransfers` on Bachs still returns `"unknown"` recipient details (deliberate: the
  id is accurate and per-row lookups would be an N+1).
- Cross-currency payouts require the account to have the balance currency; a quote for
  an unfunded pair fails at the provider with its own error.

## Future Improvements

- A `listMobileMoneyProviders()` reference lookup (Bachs `/v1/reference/momo`) so
  `mobileProvider` codes do not have to come from the dashboard.
- Batch destination lookup if payout lists become hot paths.

## Related Tasks

- `task-016-vendor-contract-fixes.md`, `task-017-money-and-refund-currency.md`.
- Technical debt #23 (crypto rails), #24 (resolved here).

## Suggested Git Commit

```
feat(transfers): enrich payout recipients, expose reconciliation fields, support quotes and destination kinds
```
