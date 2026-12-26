# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0-rc.18] — 2026-12-26

First-class Bachs Pay with OPay support for NGN checkouts (`NGN_OPAY`).

### Added

- **`"opay"` is a documented `PaymentChannel`.** It requests Bachs Pay with OPay on NGN checkouts only, maps to the exact `NGN_OPAY` corridor, and is listed in Bachs' `supportedChannels` capability.
- **Combined channel restrictions remain explicit.** `channels: ["opay", "bank_transfer"]` sends `NGN_OPAY` plus `NGN_BANK_TRANSFER`; `["opay"]` alone sends only `NGN_OPAY` and does not add bank transfer.
- **OPay reverse mapping across payment projections.** Bachs `OPAY`, `NGN_OPAY`, any `*_OPAY`, and list-item `{ type: "ngn_opay" }` values map to `channel: "opay"` in verify, fetch and list results.
- **OPay preflight reporting.** `bachs:preflight` reports `NGN_OPAY` from `enabled_payment_methods`; `--require-opay` turns a missing or disabled method into a blocking failure while keeping OPay optional by default.

### Changed

- **Explicit OPay requests fail closed.** Non-NGN amounts, catalog checkouts with no amount currency, and an unmappable OPay corridor return a typed `ValidationError` (`code: "VALIDATION"`) before any Bachs request instead of silently offering every corridor. Other channels retain their existing best-effort mapping and fallback behaviour.
- OPay payments cannot be refunded through Bachs; guides and checklists state this explicitly.

## [0.1.0-rc.17] — 2026-12-18

Typed Bachs refund and dispute webhook data, including terminal dispute outcomes.

### Added

- **Verified Bachs refund webhooks expose `event.refund`.** `RefundWebhook` normalises refund id, charge id, status, reason, reference and completion state from the provider payload. Bachs omits currency and lifetime timestamps from refund webhooks, so `amount` is present only when the payload itself carries both an amount and currency; it is never guessed from the charge or hard-coded to USD.
- **Verified Bachs dispute webhooks expose `event.dispute`.** The minimal `Dispute` domain model carries id, optional charge id, `Money` amount in the payload currency, status, reason, `inquiry`, timestamps and the event's `responseDeadlineAt` snapshot. Unknown statuses remain explicitly non-terminal.
- **`DisputeStatus` and `isFinalDisputeStatus()`.** `won`, `lost`, `closed` and `prevented` are terminal; `needs_response`, `under_review` and `unknown` are not.
- **`dispute.won` and `dispute.lost` are now normalised.** Previously they fell through to `unknown`; `closed` and `prevented` arrive through `dispute.updated`. `dispute.alert.created` remains out of scope and stays `unknown`.
- **Live refund and documented dispute fixtures.** The refund payload was captured from the Bachs sandbox event history on 2026-12-18. Dispute fixtures are labelled documented samples from Bachs' published event examples because the sandbox has no disputes and `trigger` cannot emit them.

### Changed

- `WebhookEvent` gains optional `refund` and `dispute` fields. `payload` and `raw` remain verbatim provider data, and mapping stays local with no extra provider requests.
- A signature-verified webhook with missing required fields or an unrepresentable currency is still accepted; only the typed projection is omitted.
- Payment fee-bearer and settlement lookup changes were deliberately deferred; no hidden provider calls were added to `verify()` or `fetch()`.

## [0.1.0-rc.16] — 2026-12-06

Live Bachs sandbox validation, plus the defects it found.

### Fixed

- **XOF and XAF were sent at 1/100 of their value.** ISO 4217 calls them zero-decimal, but Bachs stores two decimals for every fiat currency: sending `"1234.56"` to XOF, XAF and USD is echoed back unchanged, and `"1000"` returns `"1000.00"` (verified against the sandbox on 2026-10-19). The zero-decimal set is now empty, with a round-trip regression test and `bun run sandbox:xof` for re-checking.
- **`payments.list()` dropped the channel on Bachs.** List items send `payment_method` as `{ type, brand, last4 }` while retrieve sends `"NGN_CARD"`; the mapper reads both and degrades unknown shapes to `undefined` instead of throwing.
- **The settlement lookup could be asked for a checkout id.** `GET /v1/payments/charges/{id}` returns `404` for a `chk_` id; the adapter now skips the lookup and falls back to the charge currency.
- **Health checks swallowed their failure reason.** Both adapters log the code, status and message when a probe fails.
- **The Next.js webhook example now declares `runtime = "nodejs"` and `dynamic = "force-dynamic"`.** The SDK imports `node:crypto`, so the Edge runtime cannot serve the route; the signature is read from the forwarded headers rather than pre-extracted.
- **The Next.js catalog-checkout example passed `amount` with `products`**, which the RC15 union rejects. Examples are now type-checked in CI (`tsconfig.examples.json`), so this class of drift fails the build.
- **`createMockClient({ provider: "bachs" })` pointed at Paystack's host.** The recorded URLs now name the provider under test.
- **A clean checkout could not run `check-types`.** Examples import the package by name, and TypeScript resolved that self-reference to the gitignored `dist/`; `tsconfig.examples.json` now maps the name to `src/public-api/index.ts` (and `/nestjs` to the source adapter), while `attw`, `publint`, and the dist smoke tests still validate packaged resolution.

### Added

- **`bun run bachs:preflight`** — production readiness check for a Bachs + NGN account: key/host match, NGN acceptance and collection methods, balance/settlement currency (the value that decides refund currency), webhook secret and endpoint subscriptions, capabilities, and the NGN bank list. Refuses a live key without `BACHS_CONFIRM_LIVE=1`.
- **`docs/integration-checklist.md`** — production checklist for a Next.js app on Bachs/NGN: runtime requirements, raw-body/route config, durable webhook dedupe, refund currency rules, go-live order, monitoring.
- **Live sandbox validation suite** — `tests/integration/bachs.spec.ts` (32 assertions) and `bun run test:sandbox`, skipped without `BACHS_SECRET_KEY`.
- **Full lifecycle script** — `bun run sandbox:e2e`: initialize → verify → real hosted-checkout payment (Chromium + sandbox test card) → fetch → settlement-currency partial refund → payout destination → quote → payout → signed webhook → cleanup. 15/15 on 2026-10-19.
- **Probe scripts** — `sandbox:probe` (contract questions), `sandbox:money` (per-currency precision), `sandbox:xof` (the exponent question).
- **Webhook tooling** — `scripts/webhook-receiver.ts` verifies real deliveries with the SDK; three real captured payloads are committed as fixtures (bodies only — the endpoint secret is not).
- **`docs/bachs-sandbox-validation.md`** — runbook: endpoint fields, commands, and what the run proved.
- **Docs are now shipped in the tarball**, so the README's relative links resolve for an installed consumer.
- **Tag-driven npm release workflow** — `.github/workflows/release.yml` verifies the tag against `package.json`, runs the full pipeline, and publishes future RCs with provenance; RC16 is published manually so the npm package and trusted publisher can be created.

### Changed

- **The package is now distributed on public npm as `@theengineerscanvas/payment`.** The scope is lowercase because npm rejects uppercase in new package names. Consumers must update their import specifiers; this is a pre-1.0 breaking change.
- **Release candidates use the ordering-safe semver form `0.1.0-rc.N`.** The historical `RC16` label sorts below `RC2` as text; `rc.16` sorts correctly. RC16 is published under both `latest` and `next`; later RCs use `next` until 1.0.0.
- GitHub Packages and its `.npmrc` token instructions are retired. Installing from public npm requires no registry authentication.
- The roadmap's Bachs half of the v1.0.0 gate is checked; Paystack test mode remains.

## [0.1.0-RC15] — Unreleased

Consumer-focused correctness pass: every finding from the "SaaS adopting the SDK"
review, with the wire contracts re-verified against the vendors' published schemas.

### Fixed

- **Paystack transfers no longer fabricate the beneficiary.** `recipient` is a full object on Fetch Transfer and List Transfers (a number only on Create). `"[object Object]"` codes and `"unknown"` names are gone; `initiate` resolves the recipient via `GET /transferrecipient/{code}` (best effort, non-fatal).
- **Paystack transfer/recipient timestamps use the documented field names.** Paystack uses `createdAt`/`updatedAt` (snake `transferred_at`); reading `created_at` produced `Invalid Date` for every transfer and recipient. Readers accept both spellings and never emit an invalid date.
- **`refunds.fetch(id)` returns the real payment id.** Fetch/List Refunds return `transaction` as a numeric id while Create Refund returns an object; the mapper assumed the object shape and produced `paymentId: "undefined"`.
- **Refunds are sized in the right currency.** `RefundRequest.amount` carries `Money` through the port; Bachs partial refunds are validated against the charge's **settlement** currency (read from `GET /v1/payments/charges/{charge_id}`) and Paystack forwards the `currency` it accepts. A cross-currency refund is refused locally instead of silently refunding the wrong amount.
- **Provider business failures keep their own classification.** `mapMapperError` returns `ProviderError`/`VerificationError` unchanged instead of re-wrapping them as `Failed to parse …` with HTTP 502. `verify`/`fetch` rejections are now `VerificationError` (422, not retryable).
- **Bachs payouts stop inventing recipient details.** `fetch` enriches the destination through `GET /v1/payouts/destinations/{id}` and exposes `fee`/`totalDebited`/`sourceCurrency` for reconciliation; the code-only stub is documented.
- **Bachs channel restrictions are honoured or reported.** The "cannot restrict" warning was dead code (`"payment_method_types" in body` was always true), so an unmappable `channels` restriction was dropped silently.
- **Bachs list pagination clamps `limit` to the provider maximum (100) before computing `offset`.** Requesting `perPage: 200` skipped records between pages. Applied to payments, payouts, subscriptions, customers, and products.
- **Bank lists are complete and correctly labelled.** Paystack follows the `/bank` cursor (previously truncated at 100 with the cursor discarded) and drops deactivated institutions; Bachs requires a country for currencies it cannot map and returns `ValidationError` instead of stamping the requested currency onto another country's banks.
- **`config.retry` and `config.http` are applied.** They were accepted and ignored; retry count/delay and client-wide timeout/base URL now reach the HTTP client, and invalid values throw `ConfigurationError`.
- **`http://` base URLs are rejected at construction** (`ConfigurationError`) instead of throwing a `NetworkError` out of a `Result`-returning call at request time. `allowInsecureBaseUrl: true` opts a provider in for local stubs; `send()` reports an insecure URL as `err`.
- **`MockHttpClient` no longer turns a full-URL stub into a catch-all.** The fallback pattern was split on every colon (`https://…` → `"https"`), matching every request.
- **Paystack `refund.processing` normalises to `refund.initiated`** instead of surfacing as `payment.unknown`; webhook ids fall back to a content hash of the raw body instead of the literal string `"undefined"` (which collapsed dedupe), and refund/transfer events no longer fabricate their timestamp.
- **Paystack `otp` transfers report `requiresAction`** rather than an indistinguishable plain `pending`.
- **Transfer references are validated locally** (Paystack: 16-50 chars of `[a-z0-9-_]`), `accountReference` is forwarded for Kenya MPESA, and Paystack recipient types are derived from the currency (`nuban`/`ghipss`/`basa`/`mobile_money`) instead of being hard-coded to `nuban`.
- **Three-decimal currencies are rejected by the Bachs converter** rather than sent at 10× too little.

### Added

- **`client.transfers.createQuote()` + `quoteId`** for cross-currency payouts (Bachs quotes), with `amount` XOR `quoteId` enforced locally.
- **Payout destination kinds:** `CreateRecipientInput` accepts `type` (`bank_account`/`mobile_money`), `phoneNumber`, `mobileProvider`, `accountName`, `bankName`, `scheme`, `routingNumber`, `sortCode`.
- **`TransferRecipient.status`** (`pending_review`/`approved`/`rejected`) so a new Bachs destination can be awaited instead of discovered as a rejected payout.
- **`Payment.settlementAmount`**, **`Transfer.fee`/`totalDebited`/`sourceCurrency`**, **`RefundResult.providerStatus`** / **`Refund.providerStatus`**, **`ProviderCapabilities.supportsIdempotencyKey`**, **`ProviderConfig.allowInsecureBaseUrl`**, and an optional `country` on `listBankCodes`/`resolveAccount` for country-resolved bank lists.

### Changed (breaking, pre-1.0)

- **`PaymentRequest` is a discriminated union:** `amount` XOR `products`. A catalog checkout no longer carries an ignored amount.
- **`Payment.amount` is optional.** A catalog checkout is provider-priced, so the payment returned by `initialize()` has no amount until it exists (verify/fetch/list/webhook).
- **`InitiateTransferInput.amount` is optional**, required only when `quoteId` is absent.
- **`VerificationError` is now 422 and non-retryable** (was 502/retryable) and is actually used.
- `RefundRequest.amount` and the writes that reach providers were corrected; the internal port now takes `Money`.

### Notes

- Wire contracts re-verified against the Bachs OpenAPI document and the Paystack API reference; the shapes that had been hand-written incorrectly (transfer timestamps, refund `transaction`, transfer recipients) are now copied from the vendor samples.
- Fixture provenance and the "no hand-idealised fixtures" rule are recorded in `tests/fixtures/README.md`.
- Known gap unchanged: Bachs UGX/RWF are converted at two decimals per Bachs' schema, while ISO 4217 says zero (technical debt #21, needs one sandbox check).
- Tests: **373 passing** (was 342).

## [0.1.0-RC14] — Unreleased

### Fixed

- **Redirects are no longer followed.** `FetchHttpClient` sends `redirect: "manual"` and maps a `3xx` to a non-retryable `ProviderError` that names the status. Previously `fetch` followed redirects by default, which could reach an `http://` target (contradicting the SDK's HTTPS-only rule) or another origin.
- **`Retry-After` is honoured.** A `429`/`5xx` carrying `Retry-After` (delta-seconds or HTTP-date) delays the retry by that value, capped at 10 seconds, instead of the fixed delay. Unbounded provider values cannot stall a request.
- **Retry delay is jittered** (base 500 ms + up to 250 ms random) so a fleet of clients does not retry in lockstep.
- **`ProviderUnauthorizedError` reports the real status** — a `403` was previously surfaced with `httpStatus: 401` (`providerCode` was correct).
- **Log redaction recurses into arrays.** `ConsoleLogger` skipped array values, so `{ items: [{ apiKey }] }` logged the secret verbatim.
- **`./nestjs` resolves under legacy `node10` resolution** via a `typesVersions` fallback. `attw` is now 🟢 in all four modes for both entry points, and the CI ignore it required was removed.
- **Paystack `initialize` with an existing-customer reference fails locally with guidance** (`ValidationError` explaining that Paystack needs an email) instead of sending `email: "unknown"` and surfacing the provider's validation error.
- **The webhook rate-limit guard stays bounded under a distributed flood**: at capacity it evicts the buckets with the nearest expiry, not just expired ones.
- **`list()` / `listTransfers()` accept no arguments** (default `{}`) rather than throwing a raw `TypeError` for JavaScript callers.
- **`docs/public-api.md` Currency block declares the namespace constants it demonstrates**, so the snippet compiles as written (found by the new docs checker).

### Added

- **`bun run check:docs`** — compiles every executable TypeScript snippet in README, `llms.txt`, the agent cookbook, `public-api.md`, and the Bachs guide against the real public types. API-misuse diagnostics (unknown property/method, wrong argument count/type, missing export) fail the run; fragment noise is reported and ignored. Wired into CI's quality job. Current state: 100 snippets compiled, 0 API misuse.
- **Contract tests for previously untested paths:** `tests/contract/bachs-payouts.spec.ts` (bank codes, account resolve, destinations, payouts), `tests/contract/paystack-transfers.spec.ts` (banks, resolve, recipients, transfers), and `tests/contract/facade-matrix.spec.ts` (every catalog/billing facade method on both sides of the capability boundary).
- **NestJS rate-limit guard tests** including the flood/eviction behaviour.

### Changed

- **Coverage:** type-only modules are excluded from the report and thresholds rose from 65/60/65/65 to **80/70/80/80**. Overall statements: **86.8%** (from 75.1%); `bachs-adapter.ts` 86.2% (from 61.5%), services 78.0% (from 69.6%).
- **Agent cookbook** documents the `MockHttpClient` matching rules: exact method+URL first, then a method-blind substring fallback — register full URLs for non-GET calls and patterns only for query-carrying GETs.
- Local list helpers (`list`, `listTransfers`) are now defaulted parameters on both adapters; no public signature change beyond that.

### Notes

- No runtime behaviour change beyond the HTTP policy fixes above; the rest is tests, tooling, docs, and memory.
- Remaining known gap: four thin use-case modules (`initialize-payment`, `fetch-payment`, `create-recipient`, `fetch-transfer`) still read 0% coverage because they are exercised through services/adapters rather than called directly (technical debt #37).

## [0.1.0-RC13] — Unreleased

### Fixed

- **CJS TypeScript consumers can import the package again.** `package.json#exports` served the ESM `.d.ts` under the `require` condition, so any TypeScript consumer compiled as CommonJS (`module: node16`, the default shape of a NestJS app) failed with `TS1479` on import — including the `./nestjs` subpath, whose primary audience is CJS. Conditions are now split (`import` → `.d.ts`, `require` → `.d.cts`, both already emitted by tsup). Runtime `require` was never affected; only types were.
- **Published declarations are valid under `skipLibCheck: false`.** `dist/index.d.ts` emitted a self-referential `var fromEnv: typeof fromEnv` (`TS2502`), making the package's own `.d.ts` un-typecheckable for consumers who disable lib checking. The standalone factory is now named distinctly (`createClientFromEnv`) so the emitted namespace member references an unambiguous type.
- **Public webhook types no longer require `@types/node`.** `WebhookVerifier` and `WebhookInput` referenced `Buffer` (`TS2580` for consumers without Node types); they now use `Uint8Array`, which `Buffer` satisfies.
- **The agent cookbook's testing recipe now matches the published API.** It called `http.setResponse(...)`, which exists only in the repo's internal test helper; the published `MockHttpClient` exposes the fluent `on(...)` (plus `getRequests()`, `clearRequests()`, `reset()`). The duplicate internal helper was deleted — tests now use the public class, so docs and implementation cannot diverge again.
- **README transfers example used a property that does not exist** (`recipient.result?.code` on `Result<TransferRecipient, …>`), producing a type error for anyone copying it. It now checks `recipient.ok` and uses `recipient.value.code`.

### Changed

- **Layer enforcement is real again.** `tests/contract/layer-boundaries.spec.ts` walks the import graph and fails on any violation of the documented matrix, on NestJS imports outside `src/adapters/`, and on production code importing the test suite. Verified to catch an injected `domain → infrastructure` import. This replaces reliance on the currently-inert `boundaries/dependencies` ESLint rule (technical debt #31).
- `mapRefundResultToRefund` moved from the Paystack mapper to `src/application/mappers/refund-result-mapper.ts` — the application layer no longer imports infrastructure (two call sites were violating the matrix).
- CI workflow added (`.github/workflows/ci.yml`): Node 18/20/22 runtime matrix with unit + contract + dist smoke tests, plus quality gates (types, lint, `verify`) and packaged-artifact checks (`attw`, `publint`).

### Notes

- No runtime behaviour changed: every fix in this release is packaging, types, docs, or architecture enforcement.
- `attw` still reports `no-resolution` for `@TheEngineersCanvas/payment/nestjs` under legacy `node10` resolution; a `typesVersions` fallback is deferred (technical debt #34).

## [0.1.0-RC12] — Unreleased

### Added

- **Agent-facing documentation, shipped in the package.** Any agent that installs `@TheEngineersCanvas/payment` now has a complete, machine-first description of how to use it:
  - **`llms.txt`** — entry point: invariants, quick start, client surface, provider capability matrix, environment variables, and links to every document (absolute URLs, so an agent without the repo can fetch them).
  - **`public-api.json`** — machine-readable manifest: client facades and their **introspected** method names, both providers with their runtime capabilities, error codes and categories, environment variables, and the full Bachs webhook-event → normalised-event mapping. Produced by `scripts/generate-public-api-manifest.ts` and enforced by `tests/contract/public-api-manifest.spec.ts`, so it cannot drift from the real API.
  - **`docs/agents/cookbook.md`** — 12-section, task-by-task cookbook: setup, one-off and catalog checkouts, webhooks (signature rules per provider, event table, retries/dedupe), refunds, payouts, products, subscriptions, customers/portal, errors and retry semantics, offline testing, capability matrix, and a pitfalls checklist.
  - `package.json#files` now ships `llms.txt`, `public-api.json`, and the cookbook; keywords gain `bachs`, `subscriptions`, `billing`, `llm`, `ai-agent`.
- **Next.js examples for the full Bachs flow:** verified webhook route, server actions for one-off and subscription checkouts (including product creation), an overlay-checkout client component using `bachs.js`, a portal-session redirect, and a `?checkout_id=` success page. `examples/README.md` documents each and the tunnel requirement for local development.

### Notes

- No runtime or API changes; this release is documentation, tooling, and drift-guard tests (8 new tests).
- The agent cookbook deliberately documents *why* each rule exists (minor units, raw body, webhook-driven fulfilment, app-owned references), because those are the failure modes that cost real money.

## [0.1.0-RC11] — Unreleased

### Added

- **Recurring billing: subscription capability.** A new `SubscriptionProvider` port plus three provider-agnostic facades — `client.products`, `client.subscriptions`, `client.customers` — and the Bachs implementation. Providers that do not implement the port return **`UnsupportedProviderError`** (`code: "UNSUPPORTED"`, `httpStatus: 501`, never retryable) from every method instead of throwing, so capability checks are optional. `isSubscriptionProvider()` and the `ProviderInstance` type are exported for provider-aware code.
  - **Products:** create, read, update, archive/unarchive. Fixed, free, and pay-what-you-want (`custom`) price types; per-currency `currencyOptions`; `billingCycle` (recurring) and `trialPeriod`. Cursor pagination via `Page.nextCursor`. Bachs treats a product's cadence as immutable, so `UpdateProductInput` deliberately has no `billingCycle`.
  - **Subscriptions:** list (by customer/status), fetch, update, cancel. `update()` enforces Bachs' rule of exactly one intent per call (`productId`, `trialEnd`, `paymentMethodId`, `metadata`) and throws `ValidationError` on zero or multiple intents; plan changes carry `prorationBehavior` (`invoice_now` default, `next_cycle`, `none`). `cancel({ atPeriodEnd })` distinguishes a scheduled cancellation from an immediate one. Successful updates/cancellations emit `subscription.updated` / `subscription.canceled`.
  - **Customers and portal:** create, read, update, list (with `search`), plus `createPortalSession()` returning a short-lived, pre-authenticated hosted-portal URL (never logged by the SDK).
- **Catalog checkouts.** `PaymentRequest.products` (`PaymentRequestItem[]`: `productId`, `quantity`, optional buyer-chosen `amount`) makes a checkout from the catalog instead of a raw amount — the only way to start a subscription with Bachs. When `products` is present, `amount` is ignored and the provider receives a cart. Paystack rejects catalog checkouts with `UnsupportedProviderError` rather than silently ignoring the cart.
- **Domain vocabulary:** `Product`, `ProductPrice`, `PriceType`, `CurrencyPriceOption`, `RecurringCadence` (validating factory), `ProductStatus`, `Subscription`, `SubscriptionStatus` (trialing/active/pastDue/unpaid/canceled/paused), `PortalSession`, plus `isRecurring`, `isSubscriptionActive`, `isSubscriptionDelinquent`, `isFinalSubscriptionStatus`, and the `SubscriptionUpdated` / `SubscriptionCanceled` domain events.
- **New error:** `UnsupportedProviderError` with the `UNSUPPORTED` error code and `unsupported` category.
- **NestJS adapter:** `PaymentService` (Nest) now exposes `transfers`, `products`, `subscriptions`, and `customers` alongside the existing getters.
- **`PaymentStatus`-style safety rule:** an unrecognised subscription status maps to `paused`, never `active`, so new provider statuses cannot silently grant access.

### Changed

- `ProviderFactory.create()` now returns `ProviderInstance` (`PaymentProvider & Partial<SubscriptionProvider>`). Existing adapters are unaffected; `PaymentProvider` remains the required contract.

### Notes

- No breaking changes. 49 new tests (product/subscription/customer mapping, the Bachs billing contract, capability errors, catalog checkouts, subscription events).
- The v2 preview no longer lists "subscriptions / recurring billing" or "customer management API" — both ship here.

## [0.1.0-RC10] — Unreleased

### Added

- **Bachs provider (`"bachs"`)** — full adapter over the Bachs REST API with zero runtime dependencies:
  - **Payments:** `initialize()` creates a hosted checkout session (ad-hoc `pricing`), returning the checkout URL as `authorizationUrl`; `verify()` accepts a checkout id (`chk_`) or payment id (`ch_`/`pay_`/`chrg_`) — Bachs has no lookup-by-reference, so app-owned references are rejected with a guidance error; `fetch()` and cursor-capable `list()` included.
  - **Refunds:** `refund()` reads the charge first for the currency and the `is_refundable` pre-check, then maps Bachs' asynchronous `processing|success|failed` states; `fetchRefund()` included. One non-failed refund per charge (Bachs rule).
  - **Webhooks:** HMAC-SHA256 verification over `"{timestamp}.{rawBody}"`. Prefers `X-Bachs-Signature-V2` and accepts **any** matching `v1=` (secret rotation), falls back to `X-Bachs-Signature` + `X-Bachs-Timestamp`, enforces a 300 s replay window (configurable via `options.webhookToleranceSeconds`), and requires the endpoint signing secret (`whsec_...`) rather than falling back to the API key. Ten event families normalise onto the SDK vocabulary (`collection.*` → `payment.*`, `refund.*`, `payout.*` → `transfer.*`, `customer.subscription.*`, `invoice.*`, plus checkout/dispute/customer/conversion pass-throughs); unmapped types stay `unknown` with `originalType` preserved.
  - **Payouts:** Bachs payouts map onto the existing transfers domain — `createRecipient()` → payout destination, `initiateTransfer()`/`fetchTransfer()`/`listTransfers()` → `/v1/payouts`, plus `listBankCodes()` and `resolveAccount()`.
  - **Money:** exact minor-units ⇄ Bachs decimal-string conversion (`bachs-money.ts`) using string/BigInt arithmetic — never floats. XOF/XAF zero-decimal handling; extra fraction digits accepted only when they are trailing zeros.
  - **Environment routing:** `sk_sandbox_` keys automatically use `https://sandbox-api.bachs.io`; anything else uses production; `baseUrl` overrides.
- **`ListQuery.cursor`** and **`Page.nextCursor`** — additive, optional cursor pagination fields. Offset-based providers (Paystack) are unaffected.
- **`fromEnv()` Bachs variables:** `TEC_PAYMENT_BACHS_SECRET_KEY` / `BACHS_SECRET_KEY`, `TEC_PAYMENT_BACHS_WEBHOOK_SECRET` / `BACHS_WEBHOOK_SECRET`, `TEC_PAYMENT_BACHS_BASE_URL` / `BACHS_BASE_URL`, `TEC_PAYMENT_BACHS_TIMEOUT_MS`.
- **`Provider` union** gains the `"bachs"` literal.
- New tests: 16 money-conversion, 34 mapper, 14 webhook, and 21 provider-contract tests (`tests/contract/bachs-contract.spec.ts`) with eight Bachs fixtures.

### Notes

- No breaking changes. `ProviderCapabilities.supportsRecurring` is now honest for Bachs (recurring checkouts exist); creating subscriptions through the SDK API arrives in RC11.
- `docs/memory/technical-debt.md` gains five entries covering the ISO-4217 table, settlement-currency refunds, crypto rails, payout-destination review status, and `customer.id` on Bachs payments.

## [0.1.0-RC9] — Unreleased

### Added

- **`Currency` enum-style constants:** `Currency.NGN`, `Currency.GHS`, `Currency.ZAR`, `Currency.KES`, `Currency.USD`, `Currency.EUR`, `Currency.GBP` — pre-validated constants merged onto the validator function via a TS namespace. Both idioms now work: `Currency.NGN` (known at compile time) and `Currency("NGN")` (runtime input). Resolves the "is it an enum?" ambiguity flagged during consumer integration. Non-breaking and additive.

### Fixed

- **`docs/public-api.md` branded-type blocks** now match the real declarations. The `Currency`, `Provider`, and `MinorUnits` blocks previously documented a fictional `string & { readonly __brand: ... }` shape; the actual types are the ISO literal union (`"NGN" | ... | (string & {})`), `"paystack" | (string & {})`, and `number & { readonly [MinorUnitsSymbol]: true }`.

## [0.1.0-RC8] — Unreleased

### Fixed

- **`Currency` now exported as a runtime value from the public barrel** (previously `export type { Currency }`). The type-only export meant the bundled CJS build had no `exports.Currency` — `require("@TheEngineersCanvas/payment").Currency` was `undefined` even though the `.d.ts` declared a callable function, crashing consumers who used `Currency("NGN")` at runtime (found by a consumer during integration; consumer Tech Debt #20). `Currency("NGN")` now works identically in ESM and CJS.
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
