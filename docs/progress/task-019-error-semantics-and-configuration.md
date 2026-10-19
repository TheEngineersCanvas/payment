# Task: Error semantics, configuration, and the test double (RC15)

**Date:** 2026-10-17

## Objective

Make failures legible and configuration real: stop relabelling provider business
failures as parse errors, make `config.retry`/`config.http`/insecure-URL handling do
what they say, and fix the mock client's catch-all matching.

## Summary

- **Business failures keep their identity.** Both adapters wrapped *any* mapper
  exception as `ProviderError(…, 502, "Failed to parse …")`, so
  `payments.verify("unknown-ref")` reported a gateway outage instead of a rejected
  reference. `mapMapperError` now returns `ProviderError`/`VerificationError`
  unchanged and wraps only genuine shape failures. `VerificationError` (exported but
  never used) is now raised for verify/fetch rejections, and its defaults changed from
  502/retryable to **422/not retryable** — a rejected verification cannot succeed on
  retry.
- **Bachs subscription/catalog/customer mapping no longer rejects.** Those methods
  mapped outside their `try`, so a mapper throw escaped the `Result` contract as a
  promise rejection. They now go through the same classifier.
- **`config.retry` and `config.http` are applied.** Both were accepted and ignored:
  `maxRetries`/`delayMs` now reach `FetchHttpClient`, and `http.timeoutMs`/`http.baseUrl`
  act as client-wide defaults that a provider's own values override. Invalid values
  throw `ConfigurationError`.
- **Insecure URLs are refused at construction.** `http://` used to throw a
  `NetworkError` out of a `Result`-returning call; now `createPaymentClient` throws
  `ConfigurationError` unless the provider sets `allowInsecureBaseUrl: true` (local
  stubs only), and `send()` reports one as `err` as a second line of defence.
- **`MockHttpClient` no longer turns a full-URL stub into a catch-all.** The fallback
  pattern was produced by splitting the stored key on every colon, so
  `https://api.paystack.co/transaction/initialize` reduced to `"https"` and matched
  every request — which is exactly the form the cookbook recommends for POST stubs.
- **The public error table is complete.** `VerificationError`, `RefundError`,
  `InternalError`, and base `ProviderError` were missing from the cookbook.

## Files Changed

| File | Change |
|------|--------|
| `src/shared/errors/mapper-error.ts` | New classifier (`mapMapperError`) |
| `src/errors/verification-error.ts` | 422/non-retryable + documented purpose |
| `src/public-api/client.ts` | Retry/http config resolution, insecure-URL guard, per-provider defaults |
| `src/application/ports/provider-factory.ts` | `allowInsecureBaseUrl?` |
| `src/infrastructure/http/fetch-http-client.ts` | `maxRetries`, `retryBaseDelayMs`, `tryBuildUrl` (no throw from `send`) |
| `src/infrastructure/http/mock-http-client.ts` | First-colon split |
| `src/infrastructure/providers/{paystack,bachs}/*` | `mapMapperError` at every mapping catch site |
| `src/infrastructure/providers/bachs/bachs-subscription-client.ts` | `mapped()` helper inside the classifier |
| `src/public-api/client.test.ts`, `src/infrastructure/http/mock-http-client.test.ts` | New coverage |
| `docs/agents/cookbook.md`, `docs/security.md` | Error table, retry/idempotency truth, mock rules |

## Design Decisions

- **Classify, do not re-wrap.** A typed business error carries the code, category and
  HTTP status a consumer branches on; a parse failure is a different thing. The
  classifier draws the line at `ProviderError`/`VerificationError` — a `ValidationError`
  raised by a value object while mapping provider data is a shape failure and is
  reported as one.
- **Configuration is validated, never ignored.** Silently accepting `retry: { maxRetries: 3 }`
  is worse than rejecting it; the fields are public API, so they now work.
- **HTTPS default with one explicit escape hatch.** Tests and local stubs are a real
  need, so the insecure path exists but must be opted into per provider.

## API Changes

- Breaking (pre-1.0): a thrown `NetworkError` for `http://` becomes a construction-time
  `ConfigurationError`; `VerificationError` is 422/not retryable.
- Additive: `ProviderConfig.allowInsecureBaseUrl`, `PaymentClientConfig.retry`
  behaviour, `FetchHttpClientConfig.maxRetries`/`retryBaseDelayMs`.

## Database Changes

None.

## Security Review

- The HTTPS-only rule is now enforced earlier (construction) and reported consistently
  (`Result`), with the only opt-out explicit and per provider.
- Retry configuration does not weaken the "never retry mutations" rule: only `GET`/`HEAD`
  are retried, and `Retry-After` remains capped at 10 s.
- Error messages stay safe to return to users; the parse-failure wrapper still trims the
  provider body to `meta.body` (500 chars) and never echoes secrets.

## Testing Guide

1. `bun run test`:
   - `src/public-api/client.test.ts`: insecure URL rejected / accepted with the flag;
     invalid retry and http values throw; disabled default provider throws.
   - `src/infrastructure/http/mock-http-client.test.ts`: full-URL stub does not answer
     unrelated requests; substring fallback still works; errors are typed.
   - `tests/contract/provider-contract.spec.ts`: verify with an unknown reference
     returns `VerificationError` (422, not retryable) with no retry.
2. Manual: `createPaymentClient({ providers: { paystack: { secretKey, baseUrl: "http://localhost:4010" } } })`
   throws `ConfigurationError`; adding `allowInsecureBaseUrl: true` constructs, and a
   request then reports transport failures as `err`.
3. `bun run lint`, `bun run check-types`, `bun run verify`.

## Risks

- Consumers that caught the old thrown `NetworkError` for insecure URLs now see a
  `ConfigurationError` at construction (better placed, still loud).
- A consumer relying on the mock's colon-splitting behaviour (full-URL stub acting as a
  catch-all) will see "No mock response" where it previously got a response — that is the
  bug being fixed; the cookbook documents the matching rules.

## Future Improvements

- Consider surfacing `provider` on `HttpRequest` so a shared custom `HttpClient` can
  branch per provider without parsing the URL host (documented workaround today).

## Related Tasks

- `task-016-vendor-contract-fixes.md` … `task-019`.
- Technical debt #31 (inert ESLint boundaries rule) unchanged.

## Suggested Git Commit

```
fix(errors): classify business failures correctly and honour the retry/http configuration
```
