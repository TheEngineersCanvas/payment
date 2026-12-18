# Project Memory: Technical Debt

**Last updated:** 2026-12-06

---

## Resolved Debt (v0.1.0-RC8)

| # | Issue | Resolution |
|---|-------|------------|
| 20 | `Currency` missing from runtime exports — CJS `require("@theengineerscanvas/payment").Currency` was `undefined` while `.d.ts` declared a callable function (found during a consumer integration) | Public barrel changed `export type { Currency }` → `export { Currency }` in `src/public-api/index.ts`. Contract test now calls `Currency("NGN")` as a value (type-level regression guard) plus a runtime-factory behavior test. Added dist smoke tests (`tests/smoke/dist-currency.spec.ts`, `bun run test:dist`) that spawn real `node` against the built CJS and ESM artifacts, asserting `Currency`, `Money`, `MinorUnits`, `PaymentReference` are runtime exports. Wired into `scripts/verify-build.sh`. |

## Current Debt

| # | Issue | Reason | Impact | Fix | Priority |
|---|-------|--------|--------|-----|----------|
| 1 | `Currency` branded union uses `(string & {})` | TypeScript idiom to prevent union collapse. May behave differently in TS 6.x. | Low — type is cosmetic; runtime accepts any string. | Replace with `Currency` namespace + type if TS removes this idiom. | Low |
| 2 | Error subclasses are structurally identical | Each error file repeats the same pattern (override code, category, httpStatus, isRetryable). ~12 files with nearly identical structure. | Code duplication across error files. | Extract a base helper or use a factory function. Not in v1 — errors are intentionally explicit. Revisit in v2. | Low |
| 4 | Use cases not individually unit tested | Contract tests exercise code through the adapter boundary but coverage tool doesn't credit use case files. Four use cases at 0% coverage (fetch, initialize, list, verify). | False negative in coverage — code is tested through contract/integration tests. | Add unit tests for each use case or configure coverage to account for contract tests. | Low |
| 6 | `UlidIdGenerator` generates UUIDs, not ULIDs | Uses `randomUUID()` instead of a real ULID algorithm. | Minor — correlationId format differs from the class name. Consumers expecting sortable ULIDs get UUID v4. | Rename to `RandomIdGenerator` or implement real ULID. | Low |
| 7 | `Object.freeze` on `attempts` and `metadata` is shallow | Only the array/object reference is frozen; items inside can still be mutated. | Low — violation of `Readonly` contract if consumer mutates items. | Deep-freeze in v2. | Low |
| 8 | `RefundService.fetch` is unconditional but `fetchRefund?` is optional in the port | Non-Paystack providers get `InternalError("Provider does not support fetching individual refunds")`. | Medium — v2 provider authors forced to implement or break API. | Make mandatory or add a `capabilities.fetchRefund` flag. | Medium |

| 23 | Crypto rails are unrepresentable | `Currency` validates `^[A-Z]{3}$`; Bachs crypto assets are `USDT_TRC20`, `USDC_BASE`, `USDT_SOL`, … | Crypto charges and payout destinations surface as parse/validation errors instead of being mapped. | Model asset + network separately if Bachs crypto volumes justify it. | Low |

| 25 | `Payment.customer.id` is `"unknown"` on Bachs payments | The Bachs payment object carries only denormalised `customer { name, email }`; the customer id lives on checkout sessions and subscriptions. | Consumer code keying on `customer.id` sees a placeholder for Bachs. | Populate from the checkout session when the caller verifies by `chk_`, or extend `Payment` with a customer reference. | Low |
| 38 | Bachs payout lists return a code-only recipient stub | A payout payload carries `destination` as an id only; enriching every row would be an N+1 lookup. | `listTransfers` rows have `"unknown"` name/account/bank; `code` is accurate. | Batch destination lookups, or let callers pass known destinations. | Low |
| 39 | A caller-supplied `httpClient` is shared across providers | `PaymentClientConfig.httpClient` replaces the per-provider client, so a custom client cannot branch per provider without parsing the URL host. | Custom clients (proxies, mTLS, per-provider auth) must infer the provider from the URL. | Add an optional `provider` to `HttpRequest` (additive). | Low |
| 40 | No key-gated vendor contract test | Partly closed: `tests/integration/bachs.spec.ts` (32 live assertions) and `bun run sandbox:e2e` exist. They are skipped without a key and are not yet wired to a schedule. | A provider wire change is only caught when someone runs the sandbox suite. | Run `test:sandbox` on a schedule against the sandbox account. | Medium |

| 27 | Product multi-currency read model not mapped | Bachs returns both `price` and `prices[]`; the adapter maps `price` (which carries `currencyOptions`). | Consumers cannot read the "primary price per currency" list directly. | Map `prices[]` when a consumer needs `is_default` semantics. | Low |
| 28 | Customer `billing_address` not modelled | Bachs accepts and returns a structured billing address; the SDK exposes name, email, phone, metadata only. | Addresses must be managed in the Bachs dashboard. | Add a validated address value object when invoicing needs it. | Low |
| 29 | Portal session lifetime is not published by Bachs | The docs say "short-lived" without a TTL, so the SDK cannot cache or validate expiry. | Callers must mint a fresh session per request (documented). | Add an explicit TTL once Bachs publishes one. | Low |
| 30 | Subscription/customer list cursors are provider-derived | Those endpoints paginate by `limit`/`offset` but still return a `next_cursor`; the facade exposes it while the request side uses `page`/`limit`. | A caller following `nextCursor` on those two lists passes a value the request type does not accept. | Drop `nextCursor` from offset-based pages, or accept both in one query type. | Low |
| 31 | `boundaries/dependencies` ESLint rule is inert | Reproduced under ESLint 10 and 9, with repo and `**/src/**` patterns, object and array selector forms, and a `domain → infrastructure` import. The plugin's rule never reported. Enforcement now lives in `tests/contract/layer-boundaries.spec.ts`. | The rule can be deleted without losing anything, but its presence suggests enforcement that does not exist. | Repair the config against jsboundaries.dev v7 docs (or replace with `import/no-restricted-paths`) and delete the canary only once a probe proves the rule fires. | Medium |
| 32 | HTTP client follows redirects and ignores `Retry-After` | `fetch` is called without a `redirect` option, so a 30x is followed (an `http://` target is reachable via redirect, contradicting the SDK's HTTPS-only rule; cross-origin `Authorization` stripping is handled by undici). 429 retries use a fixed 500 ms delay and never read the provider's `Retry-After`. Retries are a single attempt (GET/HEAD only), with no jitter or backoff for 5xx. | Provider-pacing advice is ignored; a downgraded redirect target is followed. | `redirect: "error"`; honour `Retry-After` (capped); add jittered backoff for 5xx. | Medium |
| 33 | Log redaction skips arrays | `ConsoleLogger.redact()` recurses into nested objects but explicitly passes arrays through untouched. | Secrets inside logged arrays (`{ items: [{ apiKey }] }`) are printed verbatim. | Recurse element-wise into arrays. | Low |
| 34 | `./nestjs` unresolvable under legacy `node10` resolution | `exports` is ignored by `node10` resolution and there is no `typesVersions` fallback, so `attw` reports `no-resolution`. | Older TS/module setups cannot type-resolve the NestJS subpath. | Add `typesVersions` mapping `nestjs` → `./dist/adapters/nestjs/index.d.ts`. | Low |
| 35 | Paystack `initialize` with an existing customer sends `email: "unknown"` | `getEmail()` has no email for `{ kind: "existing" }`; Paystack requires a valid email for the transaction. | The provider rejects with a confusing validation error instead of a local, actionable one. | Validate locally (require an email for Paystack initialize) or resolve the customer first. | Low |
| 36 | Webhook rate-limit buckets grow under distributed abuse | The map is only swept once it holds ≥ 10,000 buckets, and the sweep deletes only expired entries. | Many distinct source IPs inside one window can grow memory before expiry. | Cap the map and evict oldest/soonest-expiring buckets under pressure. | Low |
| 37 | Thin use-case modules read 0% coverage | `initialize-payment`, `fetch-payment`, `create-recipient`, and `fetch-transfer` are exercised through services and adapters, which the coverage tool does not credit. Overall coverage is now 86.8% with adapter and facade paths covered. | The uncovered files are one-line orchestrators; the real behaviour is tested through contract and integration tests. | Add direct unit tests (assert event emission and argument passing) or credit contract tests in the coverage config. | Low |

## Open (Bachs production integration)

| # | Issue | Reason | Impact | Fix | Priority |
|---|-------|--------|--------|-----|----------|
| 44 | Dispute webhook fixtures are documented samples, not live captures | The connected sandbox account has zero disputes and `bachs trigger` cannot emit `dispute.*`. | Typed dispute mapping is pinned to Bachs' published schema; a provider wire change could go unnoticed until a real dispute arrives. | Replace the four fixtures with a real card-dispute capture when available and keep `tests/fixtures/README.md` provenance current. | Medium |
| 45 | No dispute read operation; `responseDeadlineAt` can go stale | Bachs can move a dispute's evidence deadline without sending another webhook, and evidence submission does not emit `dispute.updated`. | Consumers cannot refresh the current deadline from the SDK alone, which blocks a complete evidence workflow but not webhook-driven status/reversal handling. | Add a dispute read capability that can refresh the deadline, separate from webhook normalisation. | Medium |
| 41 | NGN-native partial refund not executed | The validation account has a USD balance with adaptive pricing, so a partial refund is sized in USD. The NGN path (balance currency == charge currency) was never run. | An NGN-settling account is the production case; the refund currency rule is the same code path but unproven there. | One ₦100 partial refund on the consumer's account before launch. | High |
| 42 | Subscription lifecycle not live-validated | Recurring products and listing are live; a checkout → renewal → cancel cycle needs a browser payment plus time. | Subscription billing is the least-proven surface in the adapter. | Run the cycle in the sandbox once a recurring checkout can be paid. | Medium |
| 43 | Sandbox auto-approves payout destinations | Production starts at `pending_review`; the async approval path was not observed. | An integration may assume a destination is immediately usable. | Confirm on the first production destination; `TransferRecipient.status` already reports it. | Low |

## Resolved Debt (v0.1.0-rc.16 / sandbox validation + public npm)

| # | Issue | Resolution |
|---|-------|------------|
| — | Uppercase npm scope blocked public publishing, and the README documented GitHub Packages as if it had been verified | Renamed to the lowercase `@theengineerscanvas/payment`, switched versions to the ordering-safe `0.1.0-rc.N`, set `publishConfig.access: public`, removed the token-based `.npmrc` instructions, and added a tag-driven release workflow with provenance. Historical `docs/progress/*` entries keep the old name. |
| — | CI audited build output before building, and Node 18 webhook tests exceeded the 5 s default | The `package` job builds before `attw`/`publint`; Vitest test and hook timeouts are 10 s. See `task-024-ci-clean-checkout.md`. |
| 21 | Currency minor-unit table assumed XOF/XAF were zero-decimal | **Wrong, and 100× costly.** Sandbox probe 2026-10-19: `"1234.56"` sent to XOF/XAF/USD is echoed unchanged and `"1000"` returns `"1000.00"`, so Bachs stores two decimals for *every* fiat currency, ISO 4217 notwithstanding. `ZERO_DECIMAL_CURRENCIES` is now empty and the regression is pinned by a round-trip test. Re-run `bun run sandbox:xof` before changing it. |
| — | Refunds were sized in the charge currency | Verified live: a USD 20.00 checkout is charged as NGN 28,984.85 with `settlement_currency: "USD"`, and a `"5.00"` partial refund is accepted as USD. The adapter refuses any other currency locally. |
| — | Settlement lookup could be asked for a checkout id | `GET /v1/payments/charges/{id}` returns `404 Charge not found` for `chk_` ids; the adapter skips the lookup and falls back to the charge currency. |
| — | `payments.list()` dropped the channel | List items send `payment_method` as `{ type, brand, last4 }` while retrieve sends `"NGN_CARD"`; the mapper now reads both and degrades unknown shapes to `undefined`. |
| — | Health checks swallowed their failure reason | Both adapters now log the error code/status/message when a probe fails. |
| — | README linked 11 docs that were not in the tarball | `package.json#files` ships them. |

## Resolved Debt (v0.1.0-RC15)

| # | Issue | Resolution |
|---|-------|------------|
| 22 | Bachs partial refunds assumed the charge currency | The adapter reads `settlement_currency` from `GET /v1/payments/charges/{charge_id}` (the only endpoint that publishes it), validates the caller's `Money` currency against it, and refuses locally on a mismatch. `Payment.settlementAmount` carries the settlement figure from list items. |
| 24 | Bachs payout destinations start in `pending_review` | `TransferRecipient.status` (`pending_review`/`approved`/`rejected`) is mapped from the destination response and from payout enrichment. |
| 26 | `PaymentRequest.amount` was required on catalog checkouts | `PaymentRequest` is a discriminated union (`amount` XOR `products`) and `Payment.amount` is optional, because the provider prices the cart. Taken in the pre-1.0 window. |
| — | Paystack transfers/recipients read `created_at`/`updated_at` (vendor sends `createdAt`/`updatedAt`) | Tolerant readers (`paystack-primitives.ts`); every mapped date asserted valid in tests. |
| — | `refunds.fetch()` produced `paymentId: "undefined"` | Refund `transaction` is a `number | { id }` union; the fetch fixture is no longer the create fixture. |
| — | `http://` base URLs threw out of a `Result`-returning call | Rejected at construction with `ConfigurationError`; explicit `allowInsecureBaseUrl` opt-in; `send()` returns `err`. |
| — | `config.retry` / `config.http` were accepted and ignored | Wired into `FetchHttpClient` (retry count/delay, timeout/base-URL defaults) and validated. |
| — | `MockHttpClient` fallback matched on `"https"` for any full-URL stub | Split on the first colon only; regression test added. |
| — | Provider business failures were relabelled as `Failed to parse …` (502) | `mapMapperError` returns typed `ProviderError`/`VerificationError` unchanged; Bachs subscription mapping moved inside the `Result` contract. |

## Resolved Debt (v0.1.0-RC14)

| # | Issue | Resolution |
|---|-------|------------|
| 32 | HTTP client followed redirects and ignored `Retry-After` | `redirect: "manual"` with a 3xx mapped to a non-retryable `ProviderError`; `Retry-After` (seconds or HTTP-date) honoured for 429/5xx, capped at 10 s; jittered base delay. `src/infrastructure/http/retry-policy.ts` is pure and unit-tested. |
| 33 | Log redaction skipped arrays | `redact()` now recurses element-wise into arrays (nested secrets redacted; primitives preserved). |
| 34 | `./nestjs` unresolvable under `node10` | `typesVersions` fallback added; `attw` reports 🟢 for `node10`, `node16` CJS/ESM, and `bundler` on both entry points, and the CI ignore was removed. |
| 35 | Paystack `initialize` with an existing customer sent `email: "unknown"` | Rejected locally with a `ValidationError` that explains the email requirement and names the supported customer shapes; contract test asserts no HTTP call is made. |
| 36 | Rate-limit bucket map could grow under a distributed flood | At capacity the guard evicts the buckets with the nearest expiry down to 90% of the cap; covered by a 10,500-request flood test. |
| — | `list()`/`listTransfers()` threw a raw `TypeError` without an argument | Both adapters default the query to `{}`; a regression test calls `listTransfers()` with no arguments. |
| — | `ProviderUnauthorizedError` reported 401 for a 403 | The class accepts an explicit `httpStatus`; the HTTP client passes the real status while the default stays 401. |

## Resolved Debt (v0.1.0-RC13)

| # | Issue | Resolution |
|---|-------|------------|
| — | `exports` served ESM types under the `require` condition (attw "masquerading as ESM"; `TS1479` for CJS TS consumers, `./nestjs` included) | Split per condition using the already-emitted `.d.cts` files; a CJS `node16` consumer fixture now typechecks clean. |
| — | `dist/index.d.ts` emitted self-referential `var fromEnv: typeof fromEnv` (`TS2502` with `skipLibCheck: false`) | Renamed the standalone factory to `createClientFromEnv` so the emitted member references an unambiguous type. |
| — | Public webhook types used `Buffer` (needs `@types/node`; `TS2580`) | `WebhookVerifier`/`WebhookInput`/`RawBodyRequest` now use `Uint8Array` (Buffer satisfies it). |
| — | Cookbook described `http.setResponse(...)`, which only existed in the internal test helper | Docs use the published fluent `http.on(...)`; the duplicate `tests/helpers/mock-http-client.ts` was deleted and tests now import the public class. |
| — | README transfers example read `recipient.result?.code` (no such property on `Result`) | Example checks `recipient.ok` and uses `recipient.value.code`. |
| — | Application layer imported the Paystack mapper (`refund-payment.ts`, `fetch-refund.ts`) | `mapRefundResultToRefund` moved to `src/application/mappers/refund-result-mapper.ts`; `tests/contract/layer-boundaries.spec.ts` now enforces the matrix (verified against an injected violation). |

## Resolved Debt (v0.1.0-RC10)

| # | Issue | Resolution |
|---|-------|------------|
| 3 | `Provider` type only listed `"paystack"` | Added the `"bachs"` literal; the `(string & {})` catch-all still accepts any registered provider id. |
| 5 | `HmacWebhookVerifier` was described as SHA-512-only | The constructor already accepts `"sha256" \| "sha512"`. Bachs adds its own verifier anyway because its headers carry multiple signatures and a timestamp: HMAC-SHA256 in `bachs-webhook.ts`. |

## Resolved Debt (v0.1.0-RC1)

| # | Issue | Resolution |
|---|-------|------------|
| — | Public barrel missing 20+ documented types | Exported `Payment`, `PaymentStatus`, `PaymentStatusKind`, `isFinalStatus`, `isTransitionAllowed`, `PaymentRequest`, `Customer`, `CustomerReference`, `PaymentChannel`, `PaymentAttempt`, `HealthStatus`, `Page<T>`, `ListQuery`, `RefundRequest`, `RefundResult`, `ProviderCapabilities`, `WebhookEvent`, `WebhookInput`, `RefundCreateInput`, `EventHandler`, `Unsubscribe`, `PaymentEventType`, `PaymentEvent`, all 9 event subtypes, `HttpClient`, `HttpRequest`, `HttpResponse`, `Clock`, `IdGenerator`. Guarded by `tests/contract/public-api.spec.ts`. |
| — | Paystack business errors (.status:false, data:null) corrupted in initialize/list/refund mappers | Added `!response.status` guards throwing `ProviderError(response.message)` in `mapInitializeResponse`, `mapPaystackListResponse`, `mapPaystackRefundResponse`. |
| — | PaymentStatus.paidAt/failedAt/refundedAt used `new Date()` instead of real Paystack timestamps | Changed `mapPaystackStatus` to accept transaction data and derive timestamps from `paid_at`, `updated_at`, `created_at`. Added timestamp assertion tests. |
| — | FetchHttpClient always emitted generic `ProviderError` instead of specialized subclasses | Rewrote `mapError` to produce `ProviderBadRequestError` (400), `ProviderUnauthorizedError` (401/403), `ProviderNotFoundError` (404), `ProviderConflictError` (409), `ProviderRateLimitError` (429). |
| — | Metadata boolean values silently dropped before Paystack | Removed boolean filter; pass through as `Readonly<Record<string, string \| number \| boolean>>`. |
| — | `Payment.id` inconsistent (reference after init, Paystack numeric ID after verify) | `Payment.id` is now optional (`id?: string`). Set to `undefined` after `initialize()`, populated by `verify()`/`fetch()`. |
| — | No correlation ID forwarded to Paystack | Added `correlationId` field to `HttpRequest`; Paystack adapter passes per-call `correlationId` to every `httpClient.send()`. |
| — | No idempotency support | Added `idempotencyKey?: string` to `PaymentRequest`, `RefundRequest`, `RefundCreateInput`. Forwarded as `Idempotency-Key` header. |
| — | Refund reference was always a fabricated correlation ID | Added optional `reference` field to `RefundCreateInput`. User-supplied reference wins; falls back to generated ID. |
| — | `fetchRefund` use case bypassed the `Clock` port | Added `clock` to `FetchRefundDeps`; uses `deps.clock` instead of inline `new Date()`. |
| — | `refundPayment` use case returned type-cast `{ ok: true, value: ... } as Result<...>` | Replaced with `ok(refund)`. |

## Resolved Debt (Phase 4)

| # | Issue | Resolution |
|---|-------|------------|
| 2 | No eslint configuration | Added `eslint.config.js` with @typescript-eslint and eslint-plugin-boundaries enforcing hexagonal layer rules |
| 3 | No `.npmignore` | Created `.npmignore` with comprehensive exclusions |
| 6 | `RefundService.fetch(id)` returns `InternalError` | Implemented real `fetch-refund.ts` use case + Paystack adapter `fetchRefund()` method via `GET /refund/:id` |
| 7 | Multi-provider webhook routing not implemented | Implemented try-all routing: iterate all providers, first signature match wins. Explicit `provider` field also supported |

## Resolved Debt (Phase 3)

| # | Issue | Resolution |
|---|-------|------------|
| — | `PaymentReference` regex too restrictive (blocks Paystack-valid chars like `.`, `=`, `,`) | Regex expanded from `^[a-zA-Z0-9_-]+$` to `^[A-Za-z0-9._=,+\-]{6,100}$` |
| — | `createPaymentClient` injected stub `webhookVerifier: { verify: () => false }` | Replaced with real `HmacWebhookVerifier(webhookSecret ?? secretKey, "sha512")` per provider |
| — | `WebhookReceived` domain event missing eventId | Added `eventId: string` field for app-side webhook deduplication |
