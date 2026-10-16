# Task: Currency Enum Constants + Branded-Type Doc Truth

**Date:** 2026-08-04

## Objective

Resolve the residual ambiguity a consumer integration surfaced after the RC8 fix: `Currency` is a validator factory, not an enum — `Currency.NGN` did not exist, and the docs' branded-type blocks described fictional `__brand` shapes that hid the ISO literal union. Make the API unambiguous and the docs truthful.

## Summary

1. **`Currency` is now validator + enum:** a TS namespace merged onto the validator function exposes pre-validated constants — `Currency.NGN`, `GHS`, `ZAR`, `KES`, `USD`, `EUR`, `GBP`. Both idioms are valid and type-checked; `Currency.NGN === Currency("NGN")`.
2. **Docs corrected:** `docs/public-api.md` blocks for `Currency`, `Provider`, `PaymentReference`, and `MinorUnits` (all four used fictional `__brand` shapes) now copy the real declarations.
3. Version bumped `0.1.0-RC8` → `0.1.0-RC9`.

## Files Changed

| File | Change |
|------|--------|
| `src/domain/money/currency.ts` | JSDoc on type + validator; `export namespace Currency` with 7 pre-validated constants |
| `tests/contract/public-api.spec.ts` | New test: constants equal their codes, type-level `const ngn: Currency = Currency.NGN`, `Currency.NGN === Currency("NGN")`; VERSION → RC9 |
| `tests/smoke/dist-currency.spec.ts` | Both CJS and ESM subprocess checks now assert `sdk.Currency.NGN === "NGN"` and `GBP` (guards namespace survives tsup treeshaking in both bundles) |
| `docs/public-api.md` | Currency/Provider/PaymentReference/MinorUnits blocks replaced with real declarations; Currency block documents both idioms |
| `README.md` | Imports `Currency` in quickstart; one-line note on the two idioms |
| `package.json`, `src/public-api/version.ts` | Version → `0.1.0-RC9` |
| `CHANGELOG.md` | `[0.1.0-RC9]` — Added (constants), Fixed (doc blocks) |
| `docs/memory/current-state.md`, `docs/roadmap/README.md` | RC9 sprint + row |
| `docs/memory/lessons-learned.md` | LL-007: branded-type docs must copy real declarations; shape-level mirror rule |
| `docs/progress/task-010-currency-enum-constants.md` | This file |

## Design Decisions

1. **Namespace merge onto the function** — TS declaration merging (`type` + `function` + `namespace` all named `Currency`) keeps a single public name with zero breaking change; constants are plain strings typed as `Currency`.
2. **Constants are pre-validated** — zero validation cost for compile-time-known codes; the validator remains for runtime input (consumer `'NGN'` literals and `Currency('NGN')` both keep working, and `Currency.NGN` becomes the recommended idiom).
3. **Fix all four doc blocks, not just Currency** — PaymentReference and MinorUnits were equally fictional (`unique symbol` brands documented as `__brand`); leaving them would repeat the exact bug consumers hit.

## API Changes

- `Currency.NGN`, `Currency.GHS`, `Currency.ZAR`, `Currency.KES`, `Currency.USD`, `Currency.EUR`, `Currency.GBP` — new constants (additive, non-breaking).
- No signature changes; no type changes.

## Security Review

- No new dependencies, no network access, no secrets. Constants are string literals — no input validation surface added. Namespace properties on an exported function do not affect module boundary checks.

## Testing Guide

```bash
bun run check-types   # tsc --noEmit
bun run lint          # ESLint
bun run test          # 150 passed | 6 skipped
bun run test:dist     # build + 2 smoke tests (CJS + ESM, incl. Currency.NGN)
```

### Manual Verification

1. `node -e "const s=require('./dist/index.cjs'); console.log(s.Currency.NGN, s.Currency('NGN'))"` → `NGN NGN`.
2. `node --input-type=module -e "import {Currency} from './dist/index.js'; console.log(Currency.NGN)"` → `NGN`.
3. `npm pack --dry-run` → `version: 0.1.0-RC9`.

### Negative Cases

- `Currency("xx")` still throws `ValidationError` (unchanged behavior, covered by contract test).
- A regression to type-only export or namespace drop is caught by contract test (type error) and dist smoke tests (runtime).

## Risks

- None identified. Additive constants on an already-exported function; both bundle formats verified by smoke tests.

## Future Improvements

- Document `Currency` idioms in `examples/` if consumer validation surfaces ergonomic gaps.

## Related Tasks

- task-009 (v0.1.0-RC8) — the fix whose verification surfaced this ambiguity
- LL-006, LL-007 — runtime-export and docs-truth lessons

## Suggested Git Commit

```
feat: add Currency.NGN enum constants, correct branded-type docs, bump to 0.1.0-RC9

- Currency namespace merged onto validator: NGN, GHS, ZAR, KES, USD, EUR, GBP
- docs/public-api.md: Currency/Provider/PaymentReference/MinorUnits blocks
  now match real declarations (was fictional __brand shapes)
- Contract + dist smoke tests assert constants in CJS and ESM builds
```
