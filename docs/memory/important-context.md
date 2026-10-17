# Project Memory: Important Context

**Last updated:** 2026-07-14

---

## Architecture Rules

1. **Stateless SDK.** The package owns no database, no connection pool, no mutable module-state. All state is the application's responsibility.
2. **Provider ignorance.** Application code never imports a provider package directly. All provider access goes through `@TheEngineersCanvas/payment`.
3. **Dependency inversion.** `domain/` imports nothing outside itself. `application/` only imports `domain/` and shared types. `infrastructure/` implements `application/ports/`.
4. **Result-over-throw.** Expected errors (provider rejection, network failure) return `Result<T, E>`. Only programmer errors (bad config, invariant broken) throw.
5. **Branded primitives.** `Money`, `PaymentReference`, `Provider`, `MinorUnits` are all branded types constructed through validating factories. Raw `number` and `string` cannot enter the system at domain boundaries.
6. **Capabilities are separate ports, not flags on one port.** Payments, transfers, and subscriptions are distinct ports. `ProviderInstance` is `PaymentProvider & Partial<SubscriptionProvider>`; the SDK detects support with `isSubscriptionProvider()` and facades return `UnsupportedProviderError` per call rather than throwing. A provider that only collects one-time payments stays valid.

## Business Rules

1. **Money is in minor units.** Always. `Money.amount` is kobo/cents/paisa. Major unit representations are purely a UI concern.
2. **Reference is app-owned.** The SDK never generates payment references. The application provides them. This makes idempotency controllable by the app.
3. **Webhook raw body is mandatory.** Signature verification requires the exact bytes received, not a re-serialized JSON. Applications must capture `req.rawBody`.
4. **Provider wire formats are adapter concerns.** Bachs requires major-unit decimal strings (`"29.00"`) and explicitly forbids minor units; the domain still carries minor units and `src/infrastructure/providers/bachs/bachs-money.ts` is the only converter (string/BigInt arithmetic, never floats). Bachs zero-decimal currencies: XOF, XAF.
5. **Provider id semantics differ and the adapter absorbs it.** Paystack `verify()` looks up by reference; Bachs has no reference lookup, so its `verify()` accepts a checkout id (`chk_`) or payment id (`ch_`/`pay_`/`chrg_`) and rejects app-owned references with a guidance error. Fulfilment is always webhook-driven.
6. **Bachs payouts are the SDK's transfers.** Bachs `POST /v1/payouts` (to a payout destination `pd_...`) maps onto `client.transfers`; Bachs' own `/v1/transfers` endpoints are Connect platform↔account movements and are not used.
7. **Subscriptions begin at checkout.** No provider has a create-subscription call; a subscription starts by completing a checkout for a recurring product. Bachs requires a catalog cart for that (`PaymentRequest.products`) — ad-hoc pricing can only sell one-off amounts — which is why the catalog-checkout path exists at all.

## Security Rules

1. **Secrets never logged.** Logger auto-redacts fields matching `secret|authorization|password|signature|api[_-]?key|card|pan|cvv`.
2. **HMAC is constant-time.** Webhook verification uses `crypto.timingSafeEqual`, never `===`.
3. **HTTPS only, no redirects.** `HttpClient` rejects `http://` URLs when a request is sent, and a `3xx` response is surfaced as a non-retryable `ProviderError` instead of being followed (`redirect: "manual"`), so a downgrade or cross-origin redirect cannot occur.
4. **Error messages are safe to return to users.** `PaymentError` subclasses have a generic `message`; details live in `meta` and `cause`.
5. **Bachs webhook signing secret is separate from the API key.** Bachs signs with a per-endpoint `whsec_...` secret (HMAC-SHA256 over `"{timestamp}.{rawBody}"`). The adapter never falls back to the secret key; a missing webhook secret returns a validation error instead of silently failing verification.
6. **Replay protection.** Bachs webhook deliveries outside a 300 s tolerance window (configurable via `options.webhookToleranceSeconds`) are rejected. `X-Bachs-Signature-V2` may carry several `v1=` values during secret rotation; any match is accepted.

## API Conventions

1. **Dual type+value export.** Domain objects that are both a type and a factory function (e.g. `Money`, `PaymentReference`) are exported under the same name. TypeScript's type/value namespace merging handles this.
2. **Public API firewall.** Only `src/public-api/index.ts` is published. Everything else is internal and may change without notice.
3. **`.js` import extensions.** All imports use the `.js` extension for the source `.ts` file (NodeNext resolution). External consumers see only `dist/` — they never import internal paths.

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
5. **Agent-facing artifacts are part of the product.** `llms.txt`, `public-api.json`, and `docs/agents/cookbook.md` are shipped in the npm tarball (`package.json#files`) and must stay accurate: the manifest is regenerated with `bun run scripts/generate-public-api-manifest.ts` whenever the client surface changes, and `tests/contract/public-api-manifest.spec.ts` fails on drift. New public methods must be added to the generator's curated lists only where introspection cannot see them (webhook events, environment variables).
6. **Published types must not depend on Node ambient types, and every condition needs its own types.** Public signatures use `Uint8Array` rather than `Buffer`, and `package.json#exports` maps `import` → `.d.ts`, `require` → `.d.cts`. Both rules exist because breaking them shipped broken types twice (RC8 runtime exports, RC13 CJS types). A CJS `node16` consumer fixture in CI is the guard.
7. **`tests/contract/layer-boundaries.spec.ts` is the architecture gate.** The `boundaries/dependencies` ESLint rule is inert (technical debt #31); the test walks the real import graph and is verified to catch an injected `domain → infrastructure` import. Add new layers/directories to the matrix there, not in the ESLint config.
