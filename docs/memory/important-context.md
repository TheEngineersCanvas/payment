# Project Memory: Important Context

**Last updated:** 2026-12-26

---

## Architecture Rules

1. **Stateless SDK.** The package owns no database, no connection pool, no mutable module-state. All state is the application's responsibility.
2. **Provider ignorance.** Application code never imports a provider package directly. All provider access goes through `@theengineerscanvas/payment`.
3. **Dependency inversion.** `domain/` imports nothing outside itself. `application/` only imports `domain/` and shared types. `infrastructure/` implements `application/ports/`.
4. **Result-over-throw.** Expected errors (provider rejection, network failure) return `Result<T, E>`. Only programmer errors (bad config, invariant broken) throw.
5. **Branded primitives.** `Money`, `PaymentReference`, `Provider`, `MinorUnits` are all branded types constructed through validating factories. Raw `number` and `string` cannot enter the system at domain boundaries.
6. **Capabilities are separate ports, not flags on one port.** Payments, transfers, and subscriptions are distinct ports. `ProviderInstance` is `PaymentProvider & Partial<SubscriptionProvider>`; the SDK detects support with `isSubscriptionProvider()` and facades return `UnsupportedProviderError` per call rather than throwing. A provider that only collects one-time payments stays valid.

## Distribution

1. **Public npm, lowercase scope.** The package is `@theengineerscanvas/payment`. npm rejects uppercase letters in new package names, so the historical `@TheEngineersCanvas` casing must never return to package metadata, imports, docs, or examples.
2. **Pre-1.0 versioning.** Canonical versions are `0.1.0-rc.N`; the numeric prerelease identifier keeps `rc.9 < rc.16`. RC17 remains on `latest`; RC18 and later prereleases use `next` only until 1.0.0. Consumers pin the exact version because breaking changes are allowed between RCs.
3. **No registry authentication.** The package is public; there is no `.npmrc` token requirement. GitHub Packages is retired.
4. **Tag-driven release.** A `v*` tag runs the release workflow, which asserts the tag matches `package.json`, runs `bun run verify`, and publishes with `--provenance`. The first RC is published manually so the npm package and trusted publisher can be created.

## Business Rules

1. **Money is in minor units.** Always. `Money.amount` is kobo/cents/paisa. Major unit representations are purely a UI concern.
2. **Reference is app-owned.** The SDK never generates payment references. The application provides them. This makes idempotency controllable by the app.
3. **Webhook raw body is mandatory.** Signature verification requires the exact bytes received, not a re-serialized JSON. Applications must capture `req.rawBody`.
4. **Provider wire formats are adapter concerns.** Bachs requires major-unit decimal strings (`"29.00"`) and explicitly forbids minor units; the domain still carries minor units and `src/infrastructure/providers/bachs/bachs-money.ts` is the only converter (string/BigInt arithmetic, never floats). **Bachs stores two decimals for every fiat currency, including XOF and XAF** — verified against the sandbox on 2026-10-19 (`"1234.56"` round-trips unchanged; `"1000"` returns `"1000.00"`). ISO 4217's zero-decimal set does not apply to this provider, so there are no zero-decimal currencies in the converter. Three-decimal currencies are rejected rather than sent 10× too small. Paystack is inconsistent about its own casing (`createdAt`/`updatedAt` on transfer/recipient objects, `created_at` on refund lists), so `paystack-primitives.ts` reads both spellings and never returns an `Invalid Date`.
5. **Provider id semantics differ and the adapter absorbs it.** Paystack `verify()` looks up by reference; Bachs has no reference lookup, so its `verify()` accepts a checkout id (`chk_`) or payment id (`ch_`/`pay_`/`chrg_`) and rejects app-owned references with a guidance error. Fulfilment is always webhook-driven.
   - Paystack `recipient` is an object on fetch/list and an id on create; `POST /transfer` therefore performs a best-effort recipient lookup, and a code-only stub is the documented fallback.
   - Refund `transaction` is a number on Fetch/List Refunds and an object on Create Refund.
   - Bachs publishes the settlement side of a charge only on `GET /v1/payments/charges/{charge_id}` (charge ids only; a `chk_` id 404s), and that currency — not the charge currency — sizes a partial refund. A production NGN account settles in NGN (charge currency == refund currency); the validation account's USD balance meant the NGN-native refund path could only be reasoned about, not executed (debt #41). A partial refund additionally needs a populated `settlement_amount`; Bachs answers `INTERNAL_ERROR` before the conversion settles.
   - **Bachs webhook payloads are not the REST payloads.** `data` carries `charge_id` (no `payment_id`), `status` is uppercase (`"SUCCEEDED"`), and `settlement_amount` can be the literal string `"None"`. The webhook layer keeps `payload`/`raw` verbatim and adds typed `refund` (`RefundWebhook`) / `dispute` (`Dispute`) projections where the payload has enough data; mapping is local and fails safe by omitting typed data, never by rejecting a verified event. Bachs refund webhooks omit currency and lifetime timestamps, so `RefundWebhook.amount` is present only when the payload explicitly carries currency — never infer it from the charge. Disputes: `won`/`lost`/`closed`/`prevented` are terminal, unknown statuses are not; `dispute.alert.created` is out of scope; `responseDeadlineAt` can move without a webhook.
   - **Dispute fixtures are documented samples, not live captures** until the sandbox account has a real dispute (`bachs trigger` cannot emit `dispute.*`). Refund fixture is a real event-history capture. Never present documented samples as live; update provenance when replaced.
   - `initiateTransfer` accepts `amount` XOR `quoteId`; a cross-currency payout needs `transfers.createQuote()` first. Mobile-money destinations need `type: "mobile_money"` + `phoneNumber`; three-decimal and crypto currencies are not representable.
6. **Bachs Pay with OPay is NGN-only and fail-closed.** `PaymentChannel "opay"` maps to corridor `NGN_OPAY` and is listed in Bachs capabilities. An explicit OPay request must never fall back to an unrestricted checkout: non-NGN amounts, catalog/no-amount-currency requests and unmappable corridors return `ValidationError` before calling Bachs. `*_OPAY` payment-method values and `{ type: "ngn_opay" }` list items reverse-map to `channel: "opay"`. OPay cannot be refunded through Bachs. Other channels keep best-effort corridor mapping.
7. **Bachs payouts are the SDK's transfers.** Bachs `POST /v1/payouts` (to a payout destination `pd_...`) maps onto `client.transfers`; Bachs' own `/v1/transfers` endpoints are Connect platform↔account movements and are not used.
8. **Subscriptions begin at checkout.** No provider has a create-subscription call; a subscription starts by completing a checkout for a recurring product. Bachs requires a catalog cart for that (`PaymentRequest.products`) — ad-hoc pricing can only sell one-off amounts — which is why the catalog-checkout path exists at all.

## Security Rules

1. **Secrets never logged.** Logger auto-redacts fields matching `secret|authorization|password|signature|api[_-]?key|card|pan|cvv`.
2. **HMAC is constant-time.** Webhook verification uses `crypto.timingSafeEqual`, never `===`.
3. **HTTPS only, no redirects.** `createPaymentClient` rejects an `http://` base URL at construction (`ConfigurationError`) unless that provider sets `allowInsecureBaseUrl: true` for local stubs; `HttpClient.send` additionally reports one as `err` rather than throwing. A `3xx` response is surfaced as a non-retryable `ProviderError` instead of being followed (`redirect: "manual"`), so a downgrade or cross-origin redirect cannot occur.
4. **Error messages are safe to return to users.** `PaymentError` subclasses have a generic `message`; details live in `meta` and `cause`.
5. **Bachs webhook signing secret is separate from the API key.** Bachs signs with a per-endpoint `whsec_...` secret (HMAC-SHA256 over `"{timestamp}.{rawBody}"`). The adapter never falls back to the secret key; a missing webhook secret returns a validation error instead of silently failing verification.
6. **Replay protection.** Bachs webhook deliveries outside a 300 s tolerance window (configurable via `options.webhookToleranceSeconds`) are rejected. `X-Bachs-Signature-V2` may carry several `v1=` values during secret rotation; any match is accepted.

## API Conventions

1. **`PaymentRequest` is a discriminated union.** `amount` XOR `products`; a catalog checkout is provider-priced, so `Payment.amount` is optional and absent until the payment exists. `InitiateTransferInput` follows the same rule for `amount` XOR `quoteId`.
2. **Dual type+value export.** Domain objects that are both a type and a factory function (e.g. `Money`, `PaymentReference`) are exported under the same name. TypeScript's type/value namespace merging handles this.
3. **Public API firewall.** Only `src/public-api/index.ts` is published. Everything else is internal and may change without notice.
4. **`.js` import extensions.** All imports use the `.js` extension for the source `.ts` file (NodeNext resolution). External consumers see only `dist/` — they never import internal paths.

## Runtime and framework constraints

1. **Node runtime only.** The SDK imports `node:crypto` (HMAC verification, content-hash webhook ids), so Next.js route handlers must declare `runtime = "nodejs"`. The Edge runtime cannot serve them.
2. **No cross-request state.** The event bus is in-process. In serverless/Next.js, a listener registered in one invocation does not exist in the next, so fulfilment must happen in the webhook route itself (or be queued), never via `client.events`.
3. **Webhook routes are dynamic.** Read the raw body with `request.text()`; never let a framework cache or statically evaluate the route.

## Coding Conventions

1. **Modifier order:** `override readonly` (not `readonly override`).
2. **No `const enum`.** Use `{ ... } as const` with derived types. `const enum` breaks with `isolatedModules`.
3. **No `verbatimModuleSyntax`.** The flag breaks dual type+value re-exports across barrel files. `tsup`/esbuild handles type stripping correctly.
4. **Error classes are flat files.** One class per file in `src/errors/`, except `ProviderError` subclasses which co-locate with their base.
5. **Tests live next to source.** `src/domain/money/money.test.ts` is next to `src/domain/money/money.ts`. Integration tests go in `tests/`.

## Important Assumptions

1. Node 18+ is the minimum runtime. `fetch`, `AbortController`, `crypto` are available globally.
2. `tsup` 8.x is the build tool. Changing to `unbuild` or `tsc` directly would require revisiting the exports config.
3. `vitest` 3.x is the test runner. Tests use `import { describe, it, expect } from "vitest"`, not globals.
4. Paystack and Bachs are both first-class providers. Provider-specific behaviour is confined to `src/infrastructure/providers/<id>/`; the domain and application layers never branch on provider id.
5. **Fixtures are copied from vendor documents, never hand-idealised.** `tests/fixtures/README.md` records each fixture's source. Three shipped bugs (transfer timestamps, refund `transaction`, recipient objects) existed because a fixture agreed with the mapper instead of the provider. The rule also covers the docs↔code mirror: when a field name or shape changes, the fixture changes first and the test must fail.
6. **Agent-facing artifacts are part of the product.** `llms.txt`, `public-api.json`, and `docs/agents/cookbook.md` are shipped in the npm tarball (`package.json#files`) and must stay accurate: the manifest is regenerated with `bun run scripts/generate-public-api-manifest.ts` whenever the client surface changes, and `tests/contract/public-api-manifest.spec.ts` fails on drift. New public methods must be added to the generator's curated lists only where introspection cannot see them (webhook events, environment variables).
7. **Published types must not depend on Node ambient types, and every condition needs its own types.** Public signatures use `Uint8Array` rather than `Buffer`, and `package.json#exports` maps `import` → `.d.ts`, `require` → `.d.cts`. Both rules exist because breaking them shipped broken types twice (RC8 runtime exports, RC13 CJS types). A CJS `node16` consumer fixture in CI is the guard.
8. **`tests/contract/layer-boundaries.spec.ts` is the architecture gate.** The `boundaries/dependencies` ESLint rule is inert (technical debt #31); the test walks the real import graph and is verified to catch an injected `domain → infrastructure` import. Add new layers/directories to the matrix there, not in the ESLint config.
