# Task: Phase 7.5 — Review Hardening and Test Depth (RC14)

**Date:** 2026-10-17

## Objective

Batches 3 and 4 of the RC12 review: the hardening items (transport policy, redaction, resolution fallback, Paystack input validation, rate-limit eviction) and the test-depth items (adapter path coverage, coverage configuration, and moving the docs-snippet harness into the repository plus CI).

## Summary

Ten fixes, all verified. The HTTP client no longer follows redirects (`redirect: "manual"`, a `3xx` becomes a non-retryable `ProviderError`) and honours `Retry-After` for 429/5xx through a new pure `retry-policy.ts` (capped at 10 s, jittered base otherwise); `ProviderUnauthorizedError` now reports a real 403 instead of 401. Log redaction recurses into arrays. A `typesVersions` fallback makes `./nestjs` resolvable under legacy `node10` resolution — `attw` is now green in all four modes, so the CI ignore was deleted. Paystack `initialize` rejects an existing-customer reference locally with actionable guidance instead of sending `email: "unknown"`. The webhook rate-limit guard evicts the nearest-expiry buckets when at capacity, and both adapters default their list queries so a JavaScript caller cannot trigger a raw `TypeError`. On the test side: `tests/contract/bachs-payouts.spec.ts`, `tests/contract/paystack-transfers.spec.ts`, and `tests/contract/facade-matrix.spec.ts` cover the paths the review flagged (payouts, bank reference, account resolve, transfers, and every catalog/billing facade method on both sides of the capability boundary), the NestJS guard gained flood tests, type-only modules are excluded from coverage, thresholds rose to 80/70/80/80, and `bun run check:docs` compiles every executable doc snippet against the real types — it found and fixed one real defect (the `Currency` block). Overall coverage moved from 75.1% to 86.8%.

## Files Changed

### New Files (6)

| File | Purpose |
|------|---------|
| `src/infrastructure/http/retry-policy.ts` | Pure `parseRetryAfterMs` / `computeRetryDelayMs` (jitter, 10 s cap) |
| `src/infrastructure/http/retry-policy.test.ts` | 9 tests: delta-seconds, HTTP-date, past dates, invalid values, cap, jitter range |
| `tests/unit/http-client-behavior.spec.ts` | 7 tests with a stubbed `fetch`: no redirect following, `Retry-After` honoured, 403 status, 5xx retry, no POST retry, timeout abort |
| `src/adapters/nestjs/webhook-rate-limit.guard.test.ts` | 3 tests: limit/throttle, option validation, 10,500-request flood stays bounded |
| `tests/contract/bachs-payouts.spec.ts` | 10 tests: bank codes, resolve (success and unresolved), destinations, payouts, list paging, currency guard, failure propagation |
| `tests/contract/paystack-transfers.spec.ts` | 8 tests: banks, resolve, recipients, transfer lifecycle, failed transfers, list paging, failures |
| `tests/contract/facade-matrix.spec.ts` | 6 tests: every facade method returns `UnsupportedProviderError` on Paystack and reaches Bachs on Bachs |
| `scripts/check-docs-snippets.ts` | Repo docs-snippet compiler with API-misuse vs fragment classification; exits non-zero on misuse |

### Modified Files (12)

| File | Change |
|------|--------|
| `src/infrastructure/http/fetch-http-client.ts` | `redirect: "manual"`, 3xx handling, `Retry-After` in error meta, jittered/`Retry-After` delay, 403 status |
| `src/errors/provider-error.ts` | `ProviderUnauthorizedError` accepts an explicit `httpStatus` |
| `src/infrastructure/logging/console-logger.ts` | Redaction recurses into arrays |
| `src/infrastructure/logging/console-logger.test.ts` | +2 tests for nested arrays and primitives |
| `src/infrastructure/providers/paystack/paystack-adapter.ts` | Existing-customer validation; `list`/`listTransfers` default query |
| `src/infrastructure/providers/bachs/bachs-adapter.ts` | `list`/`listTransfers` default query |
| `src/adapters/nestjs/webhook-rate-limit.guard.ts` | Nearest-expiry eviction at capacity |
| `package.json` | `typesVersions` for `./nestjs`; `check:docs` script; version `0.1.0-RC14` |
| `vitest.config.ts` | Type-only exclusions (`product-price`, `subscription`, transfer/customer types, `*-types.ts`, `raw-body-request`); thresholds 80/70/80/80 |
| `docs/public-api.md` | Currency namespace block fixed; error-table rows for `Retry-After` and redirects |
| `docs/security.md` | Transport policy section (redirects, `Retry-After`, retry scope) |
| `docs/agents/cookbook.md` | Mock matching rules (exact first, method-blind substring fallback) |
| `.github/workflows/ci.yml` | `check:docs` step; `attw` ignore removed |
| `docs/memory/*`, `CHANGELOG.md` | Memory, changelog, debt updates |

## Design Decisions

1. **`redirect: "manual"` over `"error".`** `"error"` rejects with a generic `TypeError` that would surface as a network error and be retried; `"manual"` returns the `3xx` so the client can produce a precise, non-retryable error naming the status.
2. **A capped `Retry-After`.** Honouring a provider exactly is right until the value is hostile or buggy; 10 seconds keeps the policy useful without letting a response stall a request path indefinitely.
3. **Policy as a pure module.** `parseRetryAfterMs`/`computeRetryDelayMs` have no I/O, so the awkward cases (HTTP-date in the past, negative values, caps, jitter bounds) are unit-testable without sleeping.
4. **Fail locally with guidance over provider errors.** Paystack's `email: "unknown"` produced an opaque provider rejection; a local `ValidationError` naming the supported shapes costs nothing and saves a round trip.
5. **Docs checker with classification.** Fragments dominate these docs, so the checker stubs app-local names and only fails on API-misuse diagnostics. It immediately justified itself by catching the self-contradicting `Currency` block.
6. **Coverage thresholds raised with the gain.** Excluding type-only modules removed phantom 0% files; the thresholds were raised to 80/70/80/80 with ~5 points of headroom rather than pinned to the current numbers.

## API Changes

- `ProviderUnauthorizedError` accepts an optional `httpStatus` (default still 401).
- `list(query?: ListQuery)` / `listTransfers(query?: ListQuery)` are optional on both adapters.
- No other signature changes. Behaviour changes are the transport policy items listed in the changelog.

## Security Review

- Redirect following removed: an `http://` downgrade or cross-origin hop via `Location` is no longer reachable.
- `Retry-After` bounded, so a malicious header cannot pin a request.
- The Paystack validation error contains no request data and is safe to surface.
- Redaction now covers arrays, closing a secret-leak path in logs.
- No new inputs, no new endpoints, no dependency additions.

## Testing Guide

```bash
bun run check-types && bun run lint && bun run check:docs && bun run test && bun run verify
bun run test:coverage        # 86.8% statements; thresholds 80/70/80/80
bunx @arethetypeswrong/cli --pack .   # all four modes green
bunx publint                          # only the sideEffects suggestion remains
```

### Manual verification performed

| Check | Result |
|-------|--------|
| `attw` | 🟢 node10, node16 CJS, node16 ESM, bundler — on `.`, `./nestjs`, `./package.json` |
| `publint` | no errors (single `sideEffects` suggestion) |
| `verify` | build, dist smoke, exports, no `src/` leaks — pass |
| `check:docs` | 100 snippets compiled, 0 API misuse |
| Coverage | 86.82% statements (from 75.13%); `bachs-adapter.ts` 86.2%; services 78.0% |
| Tests | 342 pass, 6 key-gated integration tests skipped |

## Risks

- Retry timing changes could alter provider-side load characteristics; the delay is bounded and applied only to already-retryable failures.
- `typesVersions` steers legacy resolvers to the root `.d.ts`; `attw` covers the node10 path.
- The docs checker parses markdown with regexes; exotic fences are simply not compiled (counted, not silently skipped).

## Future Improvements

- Direct unit tests for the four thin use-cases (#37).
- Adopt or explicitly decline `sideEffects` with an allowlist for the provider-registration modules.
- Live Bachs sandbox validation (blocked until Monday) — the harness is ready.

## Suggested Git Commit

```
fix(http): do not follow redirects, honour Retry-After, harden logging and guards

- redirects surface as non-retryable ProviderError (no http:// downgrade path)
- Retry-After honoured (capped 10s) via a pure retry-policy module; jittered base
- ProviderUnauthorizedError reports the real 403; redaction recurses into arrays
- typesVersions makes ./nestjs resolvable under node10 (attw fully green)
- Paystack rejects existing-customer initialize with guidance
- rate-limit guard evicts nearest-expiry buckets at capacity; list queries default
- contract tests for payouts, transfers, and the facade matrix; docs-snippet
  checker (`bun run check:docs`) in CI; coverage 86.8% with raised thresholds
- docs, memory, changelog; v0.1.0-RC14
```
