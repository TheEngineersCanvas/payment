# Task: Money correctness — refund currency, settlement sizing, provider-priced carts (RC15)

**Date:** 2026-10-17

## Objective

Stop the SDK from being able to move the wrong amount of money: refunds sized in the
charge currency when the provider settles another one, a refund currency that was
silently dropped, and a `Payment` that asserted a total the provider had not priced.

## Summary

`RefundRequest.amount` is now `Money` through the port, and both adapters use the
currency: Paystack forwards the optional `currency` its refund endpoint accepts, and
Bachs validates the caller's currency against the charge's **settlement** currency,
which it reads from `GET /v1/payments/charges/{charge_id}` (the only endpoint that
publishes `settlement_currency`; the single-payment endpoint does not). A
cross-currency refund is refused locally with a `ValidationError` naming both
currencies instead of refunding a wrong-scaled amount.

`PaymentRequest` is now a discriminated union (`amount` XOR `products`) and
`Payment.amount` is optional: a catalog checkout is priced by the provider, so the
`Payment` returned from `initialize()` no longer carries an amount the SDK invented.
`Payment.settlementAmount` exposes the settlement figure where providers publish it.

The Bachs converter also refuses three-decimal currencies (they would be sent 10× too
small) and documents the UGX/RWF ISO divergence that still needs a sandbox answer.

## Files Changed

| File | Change |
|------|--------|
| `src/application/ports/payment-provider.ts` | `RefundRequest.amount?: Money`; `RefundResult.providerStatus` |
| `src/application/use-cases/refund-payment.ts` | Passes `Money` through instead of `.amount` |
| `src/domain/payment/payment-request.ts` | Discriminated union (`amount` XOR `products`) |
| `src/domain/payment/payment.ts` | `amount?` optional, `settlementAmount?` added |
| `src/domain/refund/refund.ts` | `providerStatus?` |
| `src/application/mappers/refund-result-mapper.ts` | Carries `providerStatus` onto the domain refund |
| `bashs-adapter.ts` (`refund`, `fetchRefund`, `resolveSettlement`, `resolveRefundCurrency`) | Settlement currency resolution + local validation |
| `bachs-mapper.ts` (`mapSettlementAmount`, `mapBachsChargeSettlement`, `mapBachsCheckoutSessionCreated`) | Settlement on list items; no amount on the cart path |
| `bachs-money.ts` | Three-decimal rejection + explicit rationale |
| `paystack-adapter.ts` | Sends `amount` + `currency` on refunds; explicit amount guard on initialize |

## Design Decisions

- **The refund currency is part of the amount.** Carrying only a `number` across the
  port made a currency mismatch undetectable. Bachs has no currency field on the refund
  request, so the adapter resolves and validates instead of guessing.
- **Settlement is read at refund time, not stored.** The single-payment endpoint does
  not publish it, so resolving it inside the refund path costs one call and keeps the
  data honest. `Payment.settlementAmount` is populated on list results, where the
  provider does publish it.
- **A provider-priced cart has no amount.** Making `Payment.amount` optional was chosen
  over a fabricated total (technical debt #26). Pre-1.0 is the window for the break.
- **Fail loudly at the money boundary:** three-decimal currencies are rejected; UGX/RWF
  keep Bachs' two-decimal behaviour with the divergence documented (debt #21).

## API Changes

- Breaking (pre-1.0): `PaymentRequest` union; `Payment.amount?`;
  `InitiateTransferInput.amount?`.
- Additive: `Payment.settlementAmount`, `RefundResult.providerStatus`,
  `Refund.providerStatus`.

## Database Changes

None.

## Security Review

- No new attack surface. The refund path adds one GET to the same provider host
  (`/v1/payments/charges/{id}`) with the id percent-encoded.
- No secret or amount material is logged beyond the figures already logged; the
  settlement currency is logged, not the payload.

## Testing Guide

1. `bun run test`:
   - `tests/contract/bachs-contract.spec.ts`: partial refund sized in the settlement
     currency (`"2500.00"` on the wire) and a cross-currency refund refused with **no**
     POST issued.
   - `tests/contract/bachs-subscriptions.spec.ts`: catalog checkouts no longer pass an
     ignored amount.
   - `src/infrastructure/providers/bachs/bachs-money.test.ts`: XOF/XAF zero-decimal,
     UGX/RWF two-decimal, three-decimal rejection.
2. Manual: `client.refunds.create({ paymentId, amount: Money({ currency: "USD" }) })`
   against an NGN charge now returns `ValidationError` on Bachs before any request.
3. `bun run check-types`, `bun run lint`, `bun run check:docs` (docs snippets updated).

## Risks

- Apps that passed `amount` alongside `products` no longer compile — intentional, and
  the migration is to delete the ignored field.
- Apps that read `payment.amount` straight after `initialize()` on a catalog checkout
  must read it from `verify`/`fetch`/the webhook.
- The extra charge-status call per partial refund is one request; a full refund
  (no amount) still reads the charge for `is_refundable`.

## Future Improvements

- Expose `listRefunds()` so Paystack refund reconciliation does not need a source of
  truth outside the SDK.
- Confirm Bachs UGX/RWF precision in the sandbox and close debt #21.

## Related Tasks

- `task-016-vendor-contract-fixes.md` (same release).
- Technical debt #21 (narrowed), #22 (resolved), #26 (resolved).

## Suggested Git Commit

```
fix(refunds): carry Money through the refund port and size Bachs refunds in the settlement currency
```
