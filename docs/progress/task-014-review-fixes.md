# Task: Phase 7.4 — Review Fixes (RC13)

**Date:** 2026-10-17

## Objective

Fix everything the RC12 review found in batches 1 and 2: two published-types defects that break TypeScript consumers, two agent-facing documentation defects, and the architectural boundary enforcement that was claimed but inert.

## Summary

Seven fixes, no runtime behaviour changes. The exports map now serves per-condition types (`import` → `.d.ts`, `require` → `.d.cts`), which restores CJS TypeScript consumers — including the NestJS subpath, whose primary audience compiles to CJS. The published declarations are valid again under `skipLibCheck: false` (the self-referential `var fromEnv: typeof fromEnv` was removed by renaming the standalone factory), and public webhook types use `Uint8Array` instead of `Buffer`, dropping the implicit `@types/node` requirement from the public surface. The agent cookbook's testing recipe now uses the published fluent `http.on(...)`, and the duplicate internal mock helper was deleted so tests and docs share one implementation; the README transfers example no longer reads a non-existent `result` property. On the architecture side, `mapRefundResultToRefund` moved from the Paystack mapper into `src/application/mappers/`, and `tests/contract/layer-boundaries.spec.ts` now enforces the documented dependency matrix by walking the real import graph — verified to catch an injected `domain → infrastructure` import.

## Files Changed

### New Files (3)

| File | Purpose |
|------|---------|
| `src/application/mappers/refund-result-mapper.ts` | Provider-neutral `RefundResult` → domain `Refund` mapping (was in the Paystack mapper) |
| `tests/contract/layer-boundaries.spec.ts` | 4 tests: dependency matrix (real import graph), NestJS confined to `src/adapters/`, no production imports of `tests/`, sanity check on file discovery |
| `.github/workflows/ci.yml` | CI: Node 18/20/22 runtime matrix + quality gates + packaged-artifact checks (approved tooling) |

### Modified Files (13)

| File | Change |
|------|--------|
| `package.json` | Per-condition `exports` with `.d.cts` for `require`; version `0.1.0-RC13` |
| `src/public-api/client.ts` | `fromEnv` → `createClientFromEnv` (fixes the self-referential `.d.ts`) |
| `src/application/ports/webhook-verifier.ts` | `string \| Uint8Array` |
| `src/application/services/webhook-service.ts` | `WebhookInput.rawBody: string \| Uint8Array` |
| `src/application/use-cases/parse-webhook.ts` | `string \| Uint8Array`; decode helper typed on `Uint8Array` |
| `src/infrastructure/webhook/hmac-webhook-verifier.ts` | Param type `string \| Uint8Array` |
| `src/adapters/nestjs/raw-body-request.ts` | `rawBody?: string \| Uint8Array` |
| `src/application/use-cases/refund-payment.ts` + `fetch-refund.ts` | Import the moved mapper |
| `src/infrastructure/providers/paystack/paystack-mapper.ts` | Mapper removed (pointer comment left) |
| `tests/contract/*.spec.ts` (4 files) | Import the public `MockHttpClient`; `setResponse` → `on` |
| `docs/agents/cookbook.md` | `http.on(...)`, fluent/`reset` documented |
| `README.md` | Transfers example checks `recipient.ok` |
| `docs/architecture.md`, `docs/public-api.md`, `docs/security.md`, `eslint.config.js` | Enforcement claim corrected; `Uint8Array` types; rule marked inert |
| `docs/memory/*`, `CHANGELOG.md`, `.github/workflows/ci.yml` | Memory, changelog, CI ignore narrowed to the one remaining finding |

### Deleted (1)

`tests/helpers/mock-http-client.ts` — duplicate implementation with a divergent API.

## Design Decisions

1. **`.d.cts` over omitting `require`.** tsup already emitted `.d.cts`; referencing it costs nothing and keeps CJS consumers first-class (they are the majority of NestJS applications).
2. **Rename over cast for the `.d.ts` bug.** A cast (`as () => PaymentClient`) relies on the bundler emitting the annotation; renaming the function removes the ambiguity at the source, which is what the emitted declaration mirrors.
3. **`Uint8Array` over `/// <reference types="node" />`.** Referencing Node types from the `.d.ts` would force them on every consumer; `Buffer` extends `Uint8Array`, so widening costs callers nothing.
4. **A test canary over a broken lint rule.** The boundaries plugin proved inert under two ESLint majors and every selector/pattern form tried (probes preserved in technical debt #31). A dependency-free import-graph test enforces the matrix deterministically, runs in CI, and was verified to fail on an injected violation. The inert rule stays configured with a comment pointing at the canary so the intent is not lost.
5. **One mock class.** Keeping two `MockHttpClient` implementations with different method names is exactly how the cookbook drifted; deleting the internal copy makes divergence impossible.

## API Changes

- `WebhookInput.rawBody` / `WebhookVerifier.verify` / `RawBodyRequest.rawBody`: `string | Buffer` → `string | Uint8Array` (widening; `Buffer` callers unaffected).
- `fromEnv` is now also exported as `createClientFromEnv` (the `createPaymentClient.fromEnv` property is unchanged).
- No other public signature changes. No runtime behaviour changes.

## Security Review

- No new inputs or network paths; the redirect and `Retry-After` hardening items remain open in technical debt (#32) and are scheduled for the next batch.
- The `Uint8Array` change preserves byte-exact HMAC verification (tests cover `Buffer` inputs).
- The boundary canary also prevents the NestJS peer dependency and test code from leaking into publishable layers.

## Testing Guide

```bash
bun run check-types && bun run lint && bun run test && bun run verify
bunx publint && bunx @arethetypeswrong/cli --pack .   # expect only no-resolution (debt #34)
```

### Verification performed

| Check | Result |
|-------|--------|
| CJS consumer (`module: node16`, `skipLibCheck: false`) importing the package | clean — was `TS1479` + `TS2502` + 2× `TS2580` |
| ESM consumer (`node16`, `skipLibCheck: false`) | clean |
| Runtime CJS `require` / ESM `import` | work (unchanged) |
| `attw` | `false-esm` gone; only `node10 ./nestjs` remains (debt #34) |
| `publint` | errors gone (only the `sideEffects` suggestion remains) |
| Boundary canary | passes; fails as expected on an injected `domain → infrastructure` import |
| Docs-snippet harness (`/tmp` scratch) | `setResponse` and `recipient.result` findings gone |
| Money fuzz (20,017 cases) + webhook fuzz (5,000 cases) | unchanged pass |

## Risks

- The `exports` change alters resolution for consumers; the CJS/ESM/bundler consumer fixtures and `attw` are the guards. Package managers cache aggressively — verify with `npm pack` before publishing.
- The canary parses imports with regexes rather than a real parser. It covers `import … from`, side-effect imports, and dynamic `import("…")`; a pathological import style could evade it, which the TypeScript compiler and review cover instead.

## Future Improvements

- Batch 3 (hardening): redirect policy, `Retry-After`, backoff jitter, array redaction, `typesVersions`, Paystack existing-customer validation, rate-limit eviction.
- Batch 4 (test depth): targeted adapter tests for the untested paths, exclude type-only files from coverage, and move the docs-snippet harness from `/tmp` into the repo with a CI step.

## Suggested Git Commits

```
chore(ci): add node 18/20/22 matrix, quality gates, and package checks
```
```
fix(types): per-condition exports, valid declarations, and Uint8Array webhook bodies

- exports map: import -> .d.ts, require -> .d.cts (CJS TS consumers and the
  ./nestjs subpath can import again; attw false-esm resolved)
- rename the standalone env factory so the emitted .d.ts no longer
  self-references fromEnv (TS2502 under skipLibCheck: false)
- public webhook types use Uint8Array instead of Buffer (no @types/node needed)
- cookbook uses the published http.on(...); duplicate internal MockHttpClient
  deleted; README transfers example checks recipient.ok
- move refund-result mapping into application/mappers; add
  layer-boundaries contract test (verified against an injected violation)
- docs, memory, changelog; v0.1.0-RC13
```
