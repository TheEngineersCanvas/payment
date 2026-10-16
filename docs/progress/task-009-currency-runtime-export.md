# Task: Currency Runtime Export Fix (Consumer Tech Debt #20)

**Date:** 2026-08-04

## Objective

Fix the consumer-found bug where `Currency` was missing from the runtime exports of the built package — `require("@TheEngineersCanvas/payment").Currency` was `undefined` in the CJS build while the `.d.ts` declared a callable function. The consumer worked around it with `'NGN'` literals and flagged it as Tech Debt #20 for the SDK author.

## Summary

`Currency` is a dual type+value symbol: a branded union type AND a runtime factory function (`Currency("NGN")`). The public barrel declared it as `export type { Currency }`, which:
- Dropped `Currency` from the runtime export list in **both** ESM and CJS bundles (verified: export lists were identical and lacked `Currency`, while `Money`/`MinorUnits`/`PaymentReference` were present).
- Left `declare function Currency` in the generated `.d.ts` (shared by import and require), so TypeScript consumers compiled fine and only crashed at runtime.

Bump: `0.1.0-RC7` → `0.1.0-RC8`.

## Files Changed

| File | Change |
|------|--------|
| `src/public-api/index.ts` | `export type { Currency }` → `export { Currency }` (value + type via declaration merging) |
| `package.json` | Version → `0.1.0-RC8`; new script `test:dist` = `bun run build && vitest run --config tests/smoke/vitest.smoke.config.ts` |
| `src/public-api/version.ts` | `VERSION` → `0.1.0-RC8` |
| `tests/contract/public-api.spec.ts` | `Currency` imported as a value; workaround cast removed (`Currency("NGN")`); `typeof Currency === "function"` assertion in the value-exports test; new runtime-factory behavior test (roundtrip + invalid throws); VERSION → RC8 |
| `tests/smoke/dist-currency.spec.ts` | **New:** spawns real `node` subprocesses — CJS `require('./dist/index.cjs')` and ESM `import './dist/index.js'` — asserting `Currency`, `Money`, `MinorUnits`, `PaymentReference` are callable runtime exports |
| `tests/smoke/vitest.smoke.config.ts` | **New:** isolated vitest config for the smoke suite (only `tests/smoke/**`) |
| `vitest.config.ts` | Excludes `tests/smoke/**` from the default run (dist may not exist pre-build) |
| `scripts/verify-build.sh` | Added "Dist smoke tests" step after build |
| `CHANGELOG.md` | `[0.1.0-RC8]` section (Fixed) |
| `docs/memory/current-state.md` | RC8 sprint, test counts (149 + 2 smoke), version |
| `docs/memory/technical-debt.md` | TD #20 moved to Resolved Debt (v0.1.0-RC8) |
| `docs/memory/lessons-learned.md` | LL-006: dual type+value factories must be value-exported; never paper over contract-test errors with casts |
| `docs/roadmap/README.md` | RC8 row |
| `docs/progress/task-009-currency-runtime-export.md` | This file |

## Design Decisions

1. **Fix at the barrel, not the source module** — `currency.ts` already exports both forms correctly; only the public barrel's `export type` was wrong.
2. **Contract test as type-level guard** — calling `Currency("NGN")` in the contract test makes any regression to `export type` a TS compile error (that's exactly the error the old cast was hiding).
3. **Dist smoke tests via real `node` subprocesses** — vitest transforms ESM in-process, so loading `dist/index.js` through vitest would not faithfully represent the consumer runtime. Spawning `node` with `require`/`--input-type=module` mirrors what a consumer runtime does.
4. **Isolated test config** — smoke tests require `dist/` to exist; excluded from the default `bun run test` (which runs before build) and run via `bun run test:dist` / `scripts/verify-build.sh` after build.

## API Changes

- `Currency` is now a runtime value export from the root barrel (was type-only). No signature change: `Currency(value: string): Currency`.

## Security Review

- No new dependencies, no network access, no secrets. Smoke tests execute only locally-built artifacts with fixed assertions (no arbitrary code execution paths). No auth/validation surface changed.

## Testing Guide

```bash
bun run check-types   # tsc --noEmit
bun run lint          # ESLint
bun run test          # 149 passed | 6 skipped (smoke excluded)
bun run test:dist     # build + 2 smoke tests against real dist artifacts
```

### Manual Verification

1. `bun run build` then `node -e "const s=require('./dist/index.cjs'); console.log(s.Currency('NGN'))"` → prints `NGN`.
2. `node --input-type=module -e "import {Currency} from './dist/index.js'; console.log(Currency('NGN'))"` → prints `NGN`.
3. `npm pack --dry-run` → `version: 0.1.0-RC8`.

### Negative Cases

- `Currency("xx")` / `Currency("NOT_A_CODE")` → throws `ValidationError` (covered by contract test).
- Removing `dist/` and running `bun run test:dist` → build step recreates it; running the smoke config directly without building → clear error message.

## Risks

- None identified. Fix is additive (restores an export the docs and README already promised). The one-line barrel change cannot affect existing type usage.

## Future Improvements

- Extend the dist smoke suite to cover the `nestjs` subpath exports (guard, options token) once consumer integration exercises it.

## Related Tasks

- task-008 (v0.1.0-RC7) — the RC that shipped the type-only export regression window
- LL-005 — prior lesson about barrel/docs/test triplication

## Suggested Git Commit

```
fix: export Currency as runtime value (was type-only), bump to 0.1.0-RC8

- Public barrel exported type Currency only; CJS require() returned undefined
- Contract test now uses Currency('NGN') as a value (type-level guard)
- Add dist smoke tests (bun run test:dist) asserting runtime exports in
  built CJS/ESM artifacts; wire into verify-build.sh
- Resolves consumer Tech Debt #20
```
