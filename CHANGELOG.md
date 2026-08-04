# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0-RC9] — Unreleased

### Added

- **`Currency` enum-style constants:** `Currency.NGN`, `Currency.GHS`, `Currency.ZAR`, `Currency.KES`, `Currency.USD`, `Currency.EUR`, `Currency.GBP` — pre-validated constants merged onto the validator function via a TS namespace. Both idioms now work: `Currency.NGN` (known at compile time) and `Currency("NGN")` (runtime input). Resolves the "is it an enum?" ambiguity flagged during Kotya integration. Non-breaking and additive.

### Fixed

- **`docs/public-api.md` branded-type blocks** now match the real declarations. The `Currency`, `Provider`, and `MinorUnits` blocks previously documented a fictional `string & { readonly __brand: ... }` shape; the actual types are the ISO literal union (`"NGN" | ... | (string & {})`), `"paystack" | (string & {})`, and `number & { readonly [MinorUnitsSymbol]: true }`.

## [0.1.0-RC8] — Unreleased

### Fixed

- **`Currency` now exported as a runtime value from the public barrel** (previously `export type { Currency }`). The type-only export meant the bundled CJS build had no `exports.Currency` — `require("@TheEngineersCanvas/payment").Currency` was `undefined` even though the `.d.ts` declared a callable function, crashing consumers who used `Currency("NGN")` at runtime (found during Kotya integration; Kotya Tech Debt #20). `Currency("NGN")` now works identically in ESM and CJS.
- Contract test now uses `Currency("NGN")` as a value (regression guard) and added a `Currency` runtime-factory behavior test.
- Added dist smoke tests (`bun run test:dist`) that spawn real `node` processes against the built ESM and CJS artifacts, asserting `Currency`, `Money`, `MinorUnits`, and `PaymentReference` are runtime exports. Wired into `scripts/verify-build.sh`.

## [0.1.0-RC7] — Unreleased

### Changed

- **BREAKING:** Default NestJS webhook path renamed from `webhooks/tec` to `webhooks/payment`. Consumers relying on the old default must set `webhookPath: "webhooks/tec"` or update their provider dashboard URL.
- **`ResolveAccountResult`** now includes `accountNumber` (required) and `bankId` (optional) — previously only `accountName` was surfaced.
- **`Transfer`** now carries the provider transfer code via optional `transferCode` (Paystack: `transfer_code`, e.g. `TRF_...`) on initiate, fetch, and list results.

### Added

- **Built-in webhook rate limiting:** `PaymentModule.forRoot(config, { rateLimit: { limit, ttlMs } })` attaches a zero-dependency in-memory fixed-window guard keyed by `req.ip`, returning `429 Too Many Requests` once exceeded. No `@nestjs/throttler` installation required. `WebhookRateLimitGuard` and `WEBHOOK_RATE_LIMIT_OPTIONS` exported from the `nestjs` subpath. Rate limiting is opt-in (off by default).

## [0.1.0-RC6] — Unreleased

### Changed

- **License:** Package is now `Apache-2.0` with a full `LICENSE` file included in the published tarball (previously `UNLICENSED`).

## [0.1.0-RC5] — 2026-07-22

### Added

- **Mock client for consumer testing:** `createMockClient()` returns a `{ client, http }` pair — a fully-wired `PaymentClient` backed by a public `MockHttpClient` with a fluent `on()` builder for seeding responses, `getRequests()` for inspecting recorded calls, and `reset()` for clearing state. Exported from the public barrel along with `MockHttpClient`, `MockResponse`, and `MockClientOptions`.
- **NestJS throttler example:** `examples/nestjs/throttled-webhook.ts` shows how to combine `WebhookController` with `@nestjs/throttler` (`@UseGuards(ThrottlerGuard)` + `@Throttle({ default: { limit: 30, ttl: 60_000 } })`).
- **Testing documentation:** `docs/migration-guide.md` gained a "Testing with Mocks" section (basic seeding, request inspection, webhook testing, NestJS integration tests, chained responses). README gained a "Testing" section.

## [0.1.0-RC4] — 2026-07-22

### Added

- **Transfers domain:** `Transfer`, `TransferRecipient`, `TransferStatus` (discriminated union: pending / processing / succeeded / failed / reversed with `isFinalTransferStatus`), and `BankCode` domain types.
- **Transfer events:** `transfer.initiated`, `transfer.succeeded`, `transfer.failed`, `transfer.reversed` domain events added to the event system.
- **Transfers API:** `TransferService` facade exposed as `client.transfers` with `listBankCodes()`, `resolveAccount()`, `createRecipient()`, `initiate()`, `fetch()`, and `list()`.
- **Provider capabilities:** `ProviderCapabilities` gains `supportsTransfers` and `supportedTransferCurrencies` so consumers can feature-detect.
- **Paystack adapter:** six new adapter methods backed by a dedicated transfer mapper and types; webhook mapping for `transfer.*` events.

### Fixed

- **Webhook mapping:** Paystack `transfer.success` / `transfer.failed` / `transfer.reversed` events previously fell through to `payment.unknown`; they now map to the correct `transfer.*` domain events.

## [0.1.0-RC3] — 2026-07-21

### Added

- **Payment enrichment:** `Payment` now carries optional `fees`, `netAmount`, and `accessCode` populated from Paystack responses.
- **Correlation IDs:** `PaymentRequest`, `RefundCreateInput`, and `RefundRequest` accept an optional `correlationId`; the Paystack adapter honors it per-request and falls back to an auto-generated ID.
- **Environment fallback:** `fromEnv()` now checks `TEC_PAYMENT_*` variables first, then falls back to provider-native variables (`PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET`, `PAYSTACK_BASE_URL`).
- **NestJS webhook path:** `PaymentModule.forRoot()` accepts a configurable `webhookPath`; the webhook controller logs received events (debug) and verification failures (warn) via the injected logger.

## [0.1.0-RC2] — 2026-07-21

### Added

- **NestJS adapter:** `PaymentModule` (`forRoot` / `forRootAsync`), injectable `PaymentService`, `WebhookController` (opt-out), `NestLoggerAdapter` bridging the SDK logger to Nest's `LoggerService`, typed `RawBodyRequest`, and a dedicated subpath export `@TheEngineersCanvas/payment/nestjs`. 18 unit tests + NestJS example app.
- **GitHub Packages publishing:** registry and repository metadata configured; install docs added.

### Changed

- **Package renamed** from `@tec/payment` to `@TheEngineersCanvas/payment` across all files, examples, and JSDoc.
- **Prepublish hook:** `prepublishOnly` now runs `npm run verify`.

## [0.1.0-RC1] — 2026-07-16

### Fixed

- **CRITICAL:** Public barrel now re-exports all documented types (`Payment`, `PaymentStatus`, `Customer`, `PaymentRequest`, `HealthStatus`, `Page`, `ListQuery`, `RefundRequest`, `RefundResult`, `WebhookEvent`, `ProviderCapabilities`, `PaymentChannel`, `PaymentAttempt`, `CustomerReference`, `EventHandler`, `Unsubscribe`, `PaymentEventType`, `PaymentEvent`, all event subtypes, `HttpClient`, `HttpRequest`, `HttpResponse`, `Clock`, `IdGenerator`). Previously, TypeScript consumers could not import these types without accessing internal paths.
- **CRITICAL:** Paystack business errors (e.g., "Duplicate transaction reference") are no longer silently corrupted into "Cannot read properties of null". `mapInitializeResponse`, `mapPaystackListResponse`, and `mapPaystackRefundResponse` now throw a `ProviderError` carrying Paystack's actual `message` when `response.status` is `false`.
- **CRITICAL:** Payment status discriminators (`paidAt`, `failedAt`, `refundedAt`) now use real Paystack timestamps instead of `new Date()` (the time of mapping). `mapPaystackStatus` now takes the transaction data and derives timestamps from `paid_at`, `updated_at`, and `created_at` fields.
- **CRITICAL:** `FetchHttpClient` now emits `ProviderBadRequestError` (400), `ProviderUnauthorizedError` (401/403), `ProviderNotFoundError` (404), `ProviderConflictError` (409), and `ProviderRateLimitError` (429) instead of generic `ProviderError`. `instanceof ProviderRateLimitError` now works in user code.
- **CRITICAL:** Metadata booleans are no longer silently dropped before sending to Paystack.
- **CRITICAL:** `Payment.id` is now `undefined` after `initialize()`; only populated by `verify()`/`fetch()` with the actual Paystack numeric transaction ID. `Payment.reference` remains the stable lifecycle lookup key.

- **Webhook headers:** `WebhookInput.headers` now accepts `Record<string, string | readonly string[] | undefined>` (the actual Express type). Array values are joined with `", "` before being passed to the provider.
- **Correlation ID:** Every HTTP request now includes an `X-TEC-Correlation-Id` header carrying the per-call correlation ID for observability.
- **Idempotency key:** `PaymentRequest` and `RefundCreateInput` now accept an optional `idempotencyKey` field, forwarded as the `Idempotency-Key` HTTP header.
- **Refund reference:** `RefundCreateInput` now accepts an optional user-supplied `reference` for idempotent refund control. Falls back to a generated ID if not provided.
- **`fetchRefund` use case** now uses the injected `Clock` port instead of an inline `new Date()`.
- **`refundPayment` use case** now returns `ok(refund)` instead of a type-cast.

### Added

- `tests/contract/public-api.spec.ts`: contract test that verifies all types in `docs/public-api.md` are actually exported from the public barrel.
- `tests/unit/http-client-errors.spec.ts`: tests HTTP status → error subclass mapping.
- New mapper tests for `status: false` guards, timestamp accuracy, and `Payment.id` after initialize.

## [0.1.0] — Unreleased

### Added

- Initial release with Paystack provider support
- `createPaymentClient()` factory and `fromEnv()` convenience
- Payment lifecycle: initialize, verify, fetch, list
- Webhook reception with HMAC-SHA512 signature verification and multi-provider try-all routing
- Full and partial refunds with `create()` and `fetch()`
- Domain event system (9 event types) with in-process pub/sub
- 14 error classes with typed `Result<T, E>` discriminated unions
- Branded primitives: `Money`, `PaymentReference`, `Provider`, `Currency`, `Metadata`
- Framework-agnostic: tested with Next.js, Hono, Express snippets
- Zero runtime dependencies
- Node 18+ and Bun support
- ESLint with architectural boundary enforcement
- Code coverage reporting with vitest
