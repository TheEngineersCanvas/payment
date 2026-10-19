# Task: Live Bachs sandbox validation (RC16)

**Date:** 2026-10-19

## Objective

Prove the Bachs adapter against the real provider, close the questions RC15 could
only reason about from the OpenAPI document, and leave a repeatable runbook for the
v1.0.0 gate.

## Summary

A sandbox key made the previously blocked validation possible. Three deliverables
came out of it:

1. **Probe scripts** (`sandbox:probe`, `sandbox:money`, `sandbox:xof`) that ask the
   provider the questions no document settles, and print the raw answers.
2. **A 32-assertion integration suite** (`bun run test:sandbox`) over the real API:
   bank lists, account resolve, catalog CRUD, one-off and catalog checkouts, verify,
   payment-list mapping, customers and portal sessions, payout destinations, quotes,
   subscriptions, and webhook signature handling.
3. **A full lifecycle run** (`bun run sandbox:e2e`): initialize → verify → real
   browser payment with the sandbox test card → fetch → refund → payout destination
   → quote → payout → signed webhook → cleanup. 15/15 steps.

The run found and fixed **one live money bug** and confirmed the RC15 fixes against
real responses.

## Findings

| Finding | Impact |
|---|---|
| **XOF/XAF are two-decimal at Bachs**, not zero-decimal as ISO 4217 says | The SDK was sending those amounts at 1/100. Fixed: the zero-decimal set is empty, with a round-trip regression test and a probe script to re-check |
| Settlement currency differs from the charge currency under adaptive pricing | Confirmed the RC15 fix: a USD 20.00 checkout charges NGN 28,984.85 and refunds in USD |
| Partial refunds are sized in the settlement currency | Confirmed: `"5.00"` against that charge refunded USD 5.00; the wrong-currency guard fires with an actionable message |
| Refunds need a populated `settlement_amount` | Provider precondition: charges where it was `null` returned `INTERNAL_ERROR`. Documented; surfaced as a typed provider error |
| `GET /v1/payments/charges/{id}` accepts only charge ids | A `chk_` id 404s; the adapter skips the lookup and falls back to the charge currency |
| List items send `payment_method` as an object, retrieve as a string | `payments.list()` was dropping the channel; the mapper now reads both shapes |
| Webhook signatures: `HMAC-SHA256("{seconds}.{body}")` | Recomputed a real delivery byte-for-byte; v2, legacy, rotation and stale-replay paths all behave as implemented |
| Webhook payloads differ from REST payloads | `data.charge_id` (no `payment_id`), uppercase `status`, `settlement_amount: "None"`. Documented as a consumer-facing rule |
| The sandbox auto-approves payout destinations | `status: "approved"` immediately; production starts at `pending_review`. `TransferRecipient.status` reports whatever the provider says |
| Bachs validates customer email deliverability | `@example.com` is rejected (`EMAIL_NOT_DELIVERABLE`); the suite uses a deliverable domain |

## Files Changed

### New files

| File | Purpose |
|------|---------|
| `tests/integration/bachs.spec.ts` | 32 live assertions, skipped without `BACHS_SECRET_KEY` |
| `scripts/bachs-sandbox.ts` | Raw provider client (deliberately bypasses the SDK so answers can be compared) |
| `scripts/probe-bachs-sandbox.ts` | Contract probes: currencies, banks, settlement, quotes, endpoints |
| `scripts/probe-bachs-money.ts` | Per-currency precision |
| `scripts/probe-bachs-xof.ts` | The XOF/XAF exponent question |
| `scripts/bachs-sandbox-pay.ts` | Real hosted-checkout payment in Chromium with the sandbox test card |
| `scripts/bachs-e2e.ts` | Full lifecycle, one command, with cleanup |
| `scripts/webhook-receiver.ts` | Local receiver that verifies deliveries with the SDK and records them |
| `scripts/debug-checkout.ts` | Dumps the checkout form structure when the UI changes |
| `docs/bachs-sandbox-validation.md` | The runbook (endpoint fields, commands, findings) |
| `tests/fixtures/bachs-webhook-{collection.succeeded,checkout.completed,customer.created}.json` | Real captured payloads |
| `examples/framework-stubs.d.ts`, `tsconfig.examples.json` | Example typecheck gate |

### Modified files

| File | Change |
|------|--------|
| `bachs-money.ts` | Zero-decimal set emptied; three-decimal rejection retained |
| `bachs-adapter.ts` | Charge-id guard on the settlement lookup; health-failure logging |
| `bachs-mapper.ts` / `bachs-types.ts` | `payment_method` object shape; channel on list items |
| `bachs-webhook.test.ts` | Replays the three real captured deliveries |
| `paystack-adapter.ts` | Health-failure logging |
| `src/public-api/mock.ts` | Per-provider base URL |
| `package.json` | Sandbox scripts, examples typecheck, docs in `files` |
| `docs/{roadmap,migration-guide,bachs-guide,agents/cookbook}/`, `README.md`, `llms.txt` | Updated for the new surface and findings |

## Design Decisions

- **The probe client bypasses the SDK.** Comparing "what the provider returned" with
  "what the SDK mapped" is the whole point; using the SDK for both sides hides the
  mismatch. This is the same reasoning as the fixture-provenance rule.
- **A real browser for payment.** Bachs has no "mark as paid" API, so the only way to
  test refunds and payouts against a genuine charge is to complete the hosted
  checkout. Selectors come from `data-attr` hooks in the live page, and
  `debug-checkout.ts` recovers them if the UI changes.
- **Webhook captures are bodies, not credentials.** The endpoint secret from the run is
  not committed; tests re-sign the real bytes with a local test secret.
- **Integration tests are skipped without a key**, so CI stays offline and a
  contributor never needs sandbox access.

## API Changes

None. This task validates the RC15 surface and fixes behaviour inside it.

## Database Changes

None.

## Security Review

- The sandbox key was used from the environment, never written to a tracked file.
  (`docs/bachs-sandbox-validation.md` documents `.env.local`, which is gitignored.)
- The captured webhook fixtures contain no credentials; the endpoint secret was not
  committed. Replay tests sign with a local test secret.
- The webhook receiver verifies before acting and logs rejected signatures, so a
  spoofed delivery cannot be mistaken for a real one.
- `allowInsecureBaseUrl` is not needed anywhere in the sandbox flow: the provider is
  HTTPS and the tunnel is HTTPS.

## Testing Guide

```bash
# 1. Contract questions
bun run sandbox:probe
bun run sandbox:money
bun run sandbox:xof

# 2. Integration suite (32 assertions)
bun run test:sandbox

# 3. Full lifecycle incl. a real payment and payout
bun run sandbox:e2e

# 4. Webhook leg
BACHS_WEBHOOK_SECRET=whsec_... bun run scripts/webhook-receiver.ts
cloudflared tunnel --url http://localhost:8787
# register the URL (docs/bachs-sandbox-validation.md) and trigger an event
```

Negative cases covered: cross-currency refund refused, bank list without a country
refused, `amount` + `quoteId` refused, mobile-money destination without a phone
refused, stale webhook replay refused, tampered body refused.

## Risks

- The browser flow depends on the sandbox checkout's DOM. `debug-checkout.ts` exists
  to re-derive selectors; treat a failure there as UI drift, not an SDK regression.
- The live suite creates objects. `sandbox:e2e` cleans up by default; probes leave
  prefixed objects for inspection.
- Sandbox-specific behaviour (auto-approved destinations, `INTERNAL_ERROR` before
  settlement) may differ in production; the docs say which observations are
  sandbox-only.

## Future Improvements

- Run `test:sandbox` on a schedule so provider drift surfaces without a human.
- Add a Paystack test-mode lifecycle script (the RC15 mapper changes are only covered
  by recorded fixtures today).

## Related Tasks

- `task-016` … `task-020` (RC15 review fixes).
- Roadmap v1.0.0 gate: the Bachs half is now checked; Paystack test mode remains.

## Suggested Git Commit

```
test(bachs): validate the adapter against the live sandbox and fix XOF/XAF precision
```
