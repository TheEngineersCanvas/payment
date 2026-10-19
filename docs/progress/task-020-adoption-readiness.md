# Task: Adoption readiness — licence, provider status, install path, and memory (RC15)

**Date:** 2026-10-17

## Objective

Remove the documentation and packaging blockers a SaaS hits before it writes any code:
contradictory licensing, an over-stated provider status, an install command that cannot
work against GitHub Packages, and documentation that no longer matched the surface.

## Summary

- **Licence resolved as Apache-2.0.** `package.json` and `LICENSE` said Apache-2.0 while
  the README said "UNLICENSED — Proprietary software". The README now states Apache
  License 2.0 and points at the shipped licence file.
- **Provider status is honest.** The README table called Bachs "Live"; it is
  sandbox-validated and end-to-end live validation is the 1.0 gate. The table now says so
  and points at the Bachs guide.
- **Install path documented.** The package publishes to GitHub Packages, so the README
  shows the required `.npmrc` scope + token, and flags the pre-1.0 version policy.
- **The README's payout example is valid.** It used `reference: "payout-001"`, which
  Paystack rejects (16-50 characters of `[a-z0-9-_]`); the example now uses a compliant
  reference and the SDK validates it locally.
- **Docs match the surface:** `public-api.md` (PaymentRequest union, optional
  `Payment.amount`, settlement/fee/quote/recipient types, config tables, facade
  signatures), the agent cookbook (invariants, refund/payout recipes, complete error
  table, mock matching rules, pitfalls), the Bachs guide (settlement refunds, quotes,
  destination kinds/status, bank-country rule, two-decimal boundary), `security.md` and
  `concurrency.md` (idempotency truth per provider, HTTPS opt-in).
- **Memory updated:** fixtures rule and provenance, business/security rules, resolved
  technical debt, and a lessons-learned entry for the fixture and error-wrapping classes.

## Files Changed

| File | Change |
|------|--------|
| `README.md` | Licence, install (`.npmrc`), provider status, compliant payout reference, pre-1.0 note |
| `llms.txt` | Idempotency per provider, optional cart amount, `transfers.createQuote` |
| `docs/public-api.md` | Types and config updated to the shipped surface |
| `docs/agents/cookbook.md` | Invariants 6/7, refund + payout recipes, error table, mock rules, pitfalls |
| `docs/bachs-guide.md` | Settlement refunds, quotes, destination kinds/status, money boundaries, limitations |
| `docs/security.md`, `docs/concurrency.md` | Idempotency and HTTPS statements corrected |
| `docs/memory/*` | current-state, technical-debt, lessons-learned, important-context |
| `CHANGELOG.md`, `package.json`, `src/public-api/version.ts` | `0.1.0-RC15` |
| `tests/contract/public-api.spec.ts` | Version assertion reads `package.json` so a bump does not edit tests |

## Design Decisions

- **Apache-2.0** (owner decision): the licence file and manifest already said so; the
  README was the outlier.
- **Status over marketing**: the provider table reports what has actually been validated
  rather than what is intended, with the gate named.
- **The pre-1.0 window is used for the type breaks** (`PaymentRequest` union, optional
  `Payment.amount`, optional `InitiateTransferInput.amount`, `VerificationError` status)
  rather than carrying them to 1.0, because there are no external consumers yet.

## API Changes

Documentation only in this task; the API changes themselves are in tasks 016-019.

## Database Changes

None.

## Security Review

- Install instructions use a token placeholder (`${GITHUB_TOKEN}`) and never a literal
  credential; the README does not show a key value anywhere.
- Security documentation now states the exact HTTPS enforcement points and the single
  opt-out, and corrects the idempotency claim that could have led an app to retry an
  unsafe write.

## Testing Guide

1. `bun run check:docs` — 101 snippets compile against the real public types, 0 API misuse.
2. `bun run test` — the manifest drift test fails if `public-api.json` is stale, and the
   public-api contract test now derives the version from `package.json`.
3. Manual: follow the README install block against GitHub Packages with a
   `read:packages` token.

## Risks

- The README's provider status wording is now conservative; it should be revisited when
  the Bachs sandbox validation lands.
- The `@TheEngineersCanvas` scope is not lowercase, which npm requires for public
  packages: fine on a private GitHub Packages registry, a blocker if the package is ever
  published publicly. Flagged here rather than changed (renaming the scope is a breaking
  import change for consumers).

## Future Improvements

- Decide the public-registry story (and the scope casing) before 1.0.
- Ship the docs the README links to inside the tarball, or switch those links to
  absolute repository URLs.

## Related Tasks

- `task-016-vendor-contract-fixes.md` … `task-019-error-semantics-and-configuration.md`.

## Suggested Git Commit

```
docs: correct licensing, provider status, install instructions, and the changed surface
```
