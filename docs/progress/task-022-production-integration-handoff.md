# Task: Production integration handoff — Bachs + NGN + Next.js (RC16)

**Date:** 2026-10-19

## Objective

Close the integration checklist for the next project: a Next.js (App Router) SaaS
taking Naira through Bachs. Paystack is paused by owner decision.

## Summary

Two artefacts make the handoff verifiable rather than advisory:

1. **`bun run bachs:preflight`** — reads the live account and answers the
   questions that decide whether the integration can work: NGN accepted and
   collectable, **balance/settlement currency** (which decides the currency a
   partial refund must use), webhook secret plus endpoint subscriptions,
   capabilities, and the NGN bank list. A live key is refused unless
   `BACHS_CONFIRM_LIVE=1` is set, so it cannot be pointed at production by accident.
2. **`docs/integration-checklist.md`** — the closed checklist, with a "Verified"
   column naming how each item was proven, the Next.js route requirements, the
   NGN money model, refund/payout rules, a go-live sequence, and the gaps that
   must not be designed around.

Also fixed from the handoff review:

- the Next.js webhook example now declares `runtime = "nodejs"` (the SDK imports
  `node:crypto`; the Edge runtime cannot serve it) and
  `dynamic = "force-dynamic"`, and reads the signature from forwarded headers;
- `docs/public-api.md` now documents Bachs `verify()` semantics: it cannot look
  up an app reference, and once a charge exists `result.value.id` is the **charge
  id**, not the checkout id that was passed.

Sandbox preflight result: **9 pass · 2 warn · 1 fail**. The fail is the deleted
test endpoint; the warnings are the validation account's USD balance with
adaptive pricing — the exact difference from a Naira-settling production account.

## Files Changed

| File | Change |
|------|--------|
| `scripts/bachs-preflight.ts` | New: account/configuration readiness check with live-key guard |
| `docs/integration-checklist.md` | New: production checklist for Bachs + NGN + Next.js |
| `examples/nextjs/app/api/webhooks/bachs/route.ts` | Node runtime, dynamic route, headers-only signature, payload-shape notes |
| `docs/public-api.md` | `verify()` per-provider semantics |
| `package.json` | `bachs:preflight` script; ships the checklist |
| `README.md`, `llms.txt` | Link the checklist |
| `docs/roadmap/README.md` | Active integration target + paused Paystack |
| `docs/memory/{current-state,important-context,technical-debt}.md` | Runtime constraints, NGN settlement rule, debts #41–#43 |
| `CHANGELOG.md` | Entries under RC16 |

## Design Decisions

- **Preflight is read-only.** It never creates a payment or a product; the one
  thing it cannot prove is a live charge, which the go-live sequence covers.
- **Warnings are not failures.** A USD balance is legitimate for a platform
  account; it only changes which currency refunds use, so it warns.
- **The checklist states what is unproven.** NGN-native refunds and the
  subscription lifecycle need the consumer's own account, so they are marked
  as such rather than claimed.

## API Changes

None.

## Database Changes

None.

## Security Review

- The preflight requires `BACHS_CONFIRM_LIVE=1` before touching a live key, and
  prints no secret material.
- The Next.js example keeps secrets in server-only env and verifies before any
  side effect.
- Documented the endpoint-disable behaviour (72 h of failures) so a bad deploy
  is caught by monitoring rather than by silent non-fulfilment.

## Testing Guide

```bash
# Account readiness (sandbox)
BACHS_SECRET_KEY=sk_sandbox_... BACHS_WEBHOOK_SECRET=whsec_... bun run bachs:preflight

# Account readiness (live, explicit)
BACHS_SECRET_KEY=sk_live_... BACHS_CONFIRM_LIVE=1 bun run bachs:preflight

# Library gates
bun check-types && bun run lint && bun run test && bun run check:docs && bun run verify
```

Negative cases: live key without the confirm flag aborts; missing `whsec_` is a
failure; no enabled endpoint is a failure; missing required event subscription
is a failure.

## Risks

- The preflight trusts the account's reported capabilities; a provider-side
  feature flag can still disable a corridor later.
- NGN-native refund behaviour remains unproven until the consumer runs one
  (debt #41).
- Subscription billing is the least-proven surface (debt #42).

## Future Improvements

- Add `--write` probes (create + archive a product, create a checkout) for a
  deeper readiness check.
- Schedule the preflight and the sandbox suite.

## Related Tasks

- `task-021-bachs-sandbox-validation.md` (the validation this builds on).

## Suggested Git Commit

```
docs+tools: add the Bachs/NGN production integration checklist and preflight
```
