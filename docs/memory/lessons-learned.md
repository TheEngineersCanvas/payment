# Project Memory: Lessons Learned

**Last updated:** 2026-12-06

---

## LL-001: `verbatimModuleSyntax` breaks dual type+value re-exports

**Problem:** `export type { Money }` and `export { Money }` from the same source caused duplicate identifier errors. Discovered this after the initial barrel was written.

**Root Cause:** `verbatimModuleSyntax` changes how TypeScript resolves re-exports. When a module re-exports both the type and value form of the same name through an intermediate barrel (index.ts → types.ts → money.ts), TypeScript can't disambiguate and reports duplicates.

**Resolution:** Removed `verbatimModuleSyntax` from `tsconfig.json`. Our build tool (`tsup`) uses esbuild which strips types correctly regardless. The flag's safety was redundant.

**Prevention:** If another project needs `verbatimModuleSyntax`, avoid intermediate barrel files for dual type+value exports. Export directly from the source, or use different names for the type and value (e.g., `export { Money as createMoney }` for the factory).

---

## LL-002: `const enum` incompatible with `isolatedModules`

**Problem:** Initially wrote `const enum ErrorCode { ... }` which causes `tsc` errors with `isolatedModules: true`.

**Root Cause:** `const enum` values are inlined at compile time. When exported from a module, other modules can't reference them because `isolatedModules` treats each file independently.

**Resolution:** Replaced with:
```ts
export const ErrorCode = { CONFIGURATION: "CONFIGURATION", ... } as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
```

**Prevention:** Never use `const enum` in exported positions. Use `as const` objects with derived types instead.

---

## LL-003: Modifier order in TypeScript: `override readonly`, not `readonly override`

**Problem:** Writing `readonly override code` caused TS1029 errors in all 12 error subclass files.

**Root Cause:** TypeScript's grammar requires modifiers in a specific order: accessibility (public/private/protected) → `static` → `override` → `readonly` → `abstract`. `override` precedes `readonly`.

**Resolution:** Fixed with `sed` (find-and-replace across all error files).

**Prevention:** Use an ESLint rule to enforce modifier ordering (`@typescript-eslint/member-ordering` or similar). Add to lint config in Phase 4.

---

## LL-004: `noImplicitOverride` requires `override` on abstract property implementations

**Problem:** Expected that abstract properties don't need `override` (they're implementations, not overrides). TypeScript with `noImplicitOverride: true` disagrees.

**Root Cause:** TypeScript treats abstract property declarations as "overridable members" in the base class. Implementations in concrete subclasses must use `override`. This is by design — the flag exists to prevent accidental overrides of non-abstract members, but it also catches abstract implementations.

**Resolution:** Added `override` to all subclass property declarations.

**Prevention:** When using `noImplicitOverride: true`, always use `override` on any property that shadows one from a parent class, whether abstract or concrete.

---

## LL-005: Public API barrel must mirror docs/public-api.md; both must be guarded by a contract test

**Problem:** The `public-api/index.ts` barrel was missing 20+ types that were documented in `docs/public-api.md` and used in the README examples. TypeScript consumers importing `Payment`, `HealthStatus`, `PaymentStatus`, etc. from `@theengineerscanvas/payment` got `Module has no exported member`. This was only caught after a detailed manual code review of every type used in the docs vs. every `export` line in the barrel.

**Root Cause:** The barrel was hand-maintained without an automated check. As new types were added to the codebase and documented, nobody validated that the barrel kept pace. The build (`tsup`) and type checker (`tsc --noEmit`) both pass even when the barrel is incomplete because internal imports work fine — the bug only surfaces when an external consumer tries to import from `@theengineerscanvas/payment`.

**Resolution:** 
1. Exported all missing types from the public barrel.
2. Added `tests/contract/public-api.spec.ts` — enumerates every type referenced in `docs/public-api.md` and asserts it can be imported from `src/public-api/index.js`. If a type is added to the docs but not the barrel, the test fails at CI time.

**Prevention:** Any change to `docs/public-api.md` that adds a new type name MUST be accompanied by a matching `export` in `src/public-api/index.ts` AND a corresponding assertion in `tests/contract/public-api.spec.ts`. The test is the single source of truth for the public surface.

---

## LL-006: A dual type+value factory must be exported as a value — `export type` lies to runtime consumers

**Problem:** `Currency` is both a branded type and a runtime factory function (`Currency("NGN")`), but the public barrel declared `export type { Currency }`. tsup dropped it from the runtime exports of BOTH the ESM and CJS bundles, yet the generated `.d.ts` still declared `declare function Currency(...)`. Consumers' TypeScript compiled fine; at runtime `require("@theengineerscanvas/payment").Currency` was `undefined`, crashing a consumer application at runtime (Tech Debt #20). Docs (`docs/public-api.md`) and README examples even documented and used `Currency("NGN")` — the SDK had lied to consumers since RC1.

**Root Cause:** `export type { X }` was used for a symbol that is a runtime value (a factory function), so the name existed only at the type level. Nothing failed in-repo: internal code imported the function directly from `currency.ts`, the build passed, and the contract test had papered over the gap with a cast (`"NGN" as Parameters<typeof Money>[0]["currency"]`) instead of flagging it.

**Resolution:**
1. `src/public-api/index.ts`: `export type { Currency }` → `export { Currency }` (value + type via declaration merging, matching `Money`/`MinorUnits`/`PaymentReference`).
2. Contract test now uses `Currency("NGN")` as a value — this is the type-level regression guard, because `export type` + value use is a TS error.
3. Added `tests/smoke/dist-currency.spec.ts` (run via `bun run test:dist`): spawns real `node` processes against the built `dist/index.cjs` (require) and `dist/index.js` (import), asserting the documented value factories exist at runtime. Wired into `scripts/verify-build.sh`.

**Prevention:** When a name is documented as callable or is a factory (`Money`, `Currency`, `PaymentReference`, ...), export it as a value from the barrel — never `export type`. NEVER paper over a contract-test type error with a cast; that is the test failing and it must be investigated. Contract tests import from source; dist smoke tests are the only guard that catches bundler-level runtime omissions, so add them whenever the public value surface changes.

---

## LL-007: Branded-type docs must copy the real declaration — fictional `__brand` shapes hide the API and create fake ambiguity

**Problem:** `docs/public-api.md` documented `Currency`, `Provider`, `PaymentReference`, and `MinorUnits` as `string & { readonly __brand: "..." }` / `number & { readonly __brand: ... }`. None of those types exist in the code — `Currency` is a literal union (`"NGN" | ... | (string & {})`), `Provider` is `"paystack" | (string & {})`, and the other two use `unique symbol` brands. During a consumer integration, the integrating agent had to probe the runtime and the real `.d.ts` to discover that `Currency` is a validator, not an enum — the docs' idealized `string` shape hid the ISO literal union, which is what made "is it an enum?" a legitimate question.

**Root Cause:** Branded-type doc blocks were hand-idealized instead of copied from source. The simplification (drop the literal union, use a fictional `__brand`) changed the reader's mental model of the API without any compiler or test noticing — LL-005's "docs must mirror the barrel" rule only guarded *names*, not *type shapes*.

**Resolution:**
1. Corrected the four blocks in `docs/public-api.md` to the real declarations, with brief "brand symbol is internal" notes.
2. Removed the ambiguity permanently by adding enum-style constants merged onto the validator: `namespace Currency { export const NGN: Currency = "NGN"; ... }` — both `Currency.NGN` and `Currency("NGN")` are now valid, so neither the docs nor consumers can be wrong.
3. Contract test asserts `Currency.NGN === "NGN"`; dist smoke tests assert the constants survive in both CJS and ESM bundles.

**Prevention:** When documenting branded/factory primitives, copy the exact declaration from source — never hand-write an idealized shape. If a type is ambiguous to a reader (e.g. "enum or validator?"), that ambiguity is a product bug: resolve it in the API (namespace constants), not just in prose. LL-005's mirror rule covers shapes, not only names.

---

## LL-008: Money conversion must be exact, and lenient only about representable padding

**Problem:** Bachs requires amounts as major-unit decimal strings (`"29.00"`) while the SDK's invariant is minor units. The first `fromBachsAmount` implementation rejected any fraction with more digits than the currency's exponent, which failed on `"500.00"` for XOF (zero-decimal). The test caught it, but the *right* answer was not to relax the check wholesale — that would have silently accepted a genuine precision loss.

**Root Cause:** "More digits than the currency allows" conflates two different cases: provider padding that is mathematically lossless (`500.00` XOF, `1.000` USD) and real values the currency cannot represent (`1.5` XOF, `12.345` USD). Only the second is an error.

**Resolution:** Extra fraction digits are accepted **only** when every one of them is a zero; the significant part is still sliced to the currency exponent. Scaling uses `BigInt` on split integer/fraction parts — never `parseFloat`, and never `Number(x) * 100` (`0.29 * 100 === 28.999999999999996`).

**Prevention:** When a provider's money format differs from the SDK's, write the converter with integer/string arithmetic and state both rules explicitly in tests: lossless forms accepted, lossy forms rejected. Never use floating-point arithmetic at a currency boundary, and never "fix" a precision test by widening the accepted range — decide which inputs are lossless first.

---

## LL-009: Code against the provider's OpenAPI schema, not its marketing guides

**Problem:** Researching Bachs from its written guides produced several contradictions: the payments status guide documents `open`/`incomplete` statuses and a `substatus` field that appear **nowhere** in the API schema; the `refund.paid` event example shows `status: "paid"` and `fee_bearer: "merchant"` while the refund object's enum is `success` and `org`; the list endpoints use three different envelope shapes. Implementing from the guides would have produced mappers that never match live payloads.

**Root Cause:** Provider documentation pages are written for humans and drift from the machine contract. Guides are edited independently of the schema generator and are rarely re-validated against it.

**Resolution:** Every DTO and status enum in `src/infrastructure/providers/bachs/bachs-types.ts` was taken from the published OpenAPI document (`docs.bachs.io/docs/openapi/openapi.json`), and fixtures keep the exact wire shapes. Status mappers also default unknown values to a fail-safe state (`pending`) because the provider may add values without notice.

**Prevention:** When integrating a third-party API, fetch the machine-readable schema first and treat it as the source of truth; use prose guides only for intent and workflow. Record every guide/schema contradiction in the integration notes, and make status mappers fail safe rather than throw on unknown values.

---

## LL-010: A provider feature that cannot be represented must fail loudly, not approximately

**Problem:** Bachs supports crypto rails whose "currencies" are asset+network strings (`USDT_TRC20`, `USDC_BASE`). The SDK's `Currency` type validates `^[A-Z]{3}$`, so casting those values would have produced a `Money` with a nonsense currency, and letting the validator throw would have failed payment mapping in an unhelpful place.

**Root Cause:** The domain models ISO 4217 only. Crypto is a different concept (asset + network), and pretending it is a currency is the actual bug.

**Resolution:** Crypto payout destinations and charges surface as explicit parse/validation errors naming the field, the limitation is documented in `docs/bachs-guide.md`, and it is tracked as technical debt rather than approximated. Where a secondary field (fees) could be crypto-denominated, the fee is dropped with a comment instead of failing the whole payment.

**Prevention:** At a domain boundary, prefer a clear failure over a lossy cast. Document the gap in the integration guide and technical debt so the product decision (extend the domain vs. stay unsupported) is explicit rather than accidental.

---

## LL-011: A fixture written from memory is a bug waiting to ship

**Problem:** Three defects shipped green through CI and were only found by a consumer-side review: every Paystack transfer and recipient carried `Invalid Date` (the code read `created_at`/`updated_at`; Paystack sends `createdAt`/`updatedAt`), `refunds.fetch()` returned `paymentId: "undefined"` (Fetch Refund returns `transaction` as a number while Create Refund returns an object), and every transfer `recipient` was `"[object Object]"` (fetch/list embed the recipient object; create returns an id). In each case the unit test, the contract test, and the fixture all agreed with the *code* rather than with the provider.

**Root Cause:** Fixtures were hand-written to match what the mapper expected. A test that restates the mapper's assumption cannot detect that the assumption is wrong, and the provider's own documentation was never treated as the executable source of truth.

**Resolution:** Every Paystack fixture and mapper was re-derived from the published samples (`https://paystack.com/docs/api/transfer/`, `/refund/`, `/miscellaneous/`) and the Bachs OpenAPI document. `tests/fixtures/README.md` records the provenance of each fixture and the rule: fixtures are copied from a vendor document or a recorded capture, never idealised. Testing was extended to the class rather than the instance (`assertValidDates` on every mapped date, the fetch-refund fixture separated from the create-refund fixture).

**Prevention:** Treat the vendor's machine-readable contract as the source of truth (LL-009), and make fixture provenance reviewable. When a mapping bug is found, fix the fixture first and watch the test fail — if it does not fail, the test was asserting the bug.

---

## LL-012: Never re-wrap a typed business error in a generic infrastructure error

**Problem:** Both adapters wrapped *any* exception raised while mapping a provider response as `ProviderError(…, httpStatus: 502, "Failed to parse …")`. The mappers deliberately raise typed errors for provider business outcomes, so `payments.verify("unknown-ref")` told the caller a gateway was broken (502, code `PROVIDER`) when Paystack had answered correctly and declined the reference. Consumers branching on `code`/`category`/`httpStatus` — and alerting on 5xx — were misled in the same direction.

**Root Cause:** A `catch` around the whole mapping pipeline was the shortest way to keep the `Result` contract, and "wrap everything" was not distinguished from "classify". `VerificationError` existed in the public barrel for exactly this case and had never been used.

**Resolution:** `mapMapperError` passes `ProviderError`/`VerificationError` through untouched and wraps only genuine shape failures; `VerificationError` is raised for verify/fetch rejections with 422/non-retryable defaults; the Bachs subscription client's mapping moved inside the same classifier (it previously escaped the `Result` contract as a promise rejection).

**Prevention:** In any boundary `catch`, ask "does this error already carry a classification the caller needs?" Typed errors are payload, not noise. When a public error class ships, either use it or delete it — an unused exported class is a design gap (see `VerificationError`).

---

## LL-013: The provider's documentation is not the provider's behaviour

**Problem:** The SDK treated XOF and XAF as zero-decimal because ISO 4217 says so, and the Bachs guide said "decimal string at the currency's precision". A live sandbox run showed Bachs stores two decimals for every fiat currency: sending `"1234.56"` to XOF, XAF and USD returns `"1234.56"`, and `"1000"` returns `"1000.00"`. Every XOF/XAF amount the SDK sent was 1/100 of the intended value — a silent 100× undercharge on two live currencies.

**Root Cause:** Three sources were treated as interchangeable: the ISO standard, the provider's prose, and the provider's actual storage. They disagreed, and nothing in the test suite could see the disagreement because every fixture was hand-written from the same assumption.

**Resolution:** `ZERO_DECIMAL_CURRENCIES` is empty, with a comment naming the probe that established it, a round-trip regression test, and `bun run sandbox:xof` to re-check after any provider change. The same run also corrected the record on settlement-currency refunds (a USD 20.00 checkout charges as NGN 28,984.85 and refunds in USD) and on webhook payloads, which are not the REST payloads (`charge_id`, uppercase `status`, `"None"` amounts).

**Prevention:** For any value that crosses a provider boundary, the question is not "what does the standard say" but "what does this provider store". Run the probe scripts in `docs/bachs-sandbox-validation.md` when integrating a currency, and treat a provider's own dashboard/API response as the contract of record.

---

## LL-014: A packed tarball is not proof that a package is installable

**Problem:** The integration checklist marked "Install from GitHub Packages" as verified because the README had `.npmrc` instructions and `npm pack --dry-run` produced the expected files. The consumer still could not install the package: nothing had been published, the package name contained uppercase letters that npm rejects, and the version string `0.1.0-RC16` sorts below `0.1.0-RC2` as text.

**Root Cause:** Packaging checks were local and self-referential. They proved the source tree could produce a tarball, not that a clean consumer could resolve the package from a registry. The registry, the package name, and the version ordering are all external contracts.

**Resolution:** The package was renamed to the lowercase `@theengineerscanvas/payment`, versions moved to `0.1.0-rc.N`, and distribution switched to public npm. The checklist now requires an actual `npm view` and a clean-room install, not a README claim.

**Prevention:** For any published package, the release gate ends with a clean-room install from the registry (`bun add --exact …` in an empty directory) plus an ESM and CJS smoke import. Publish under the real name; never validate only the tarball.

---

## LL-015: A working tree with build artifacts hides clean-checkout failures

**Problem:** `bun run verify` passed locally, but a fresh checkout failed at `check-types`: the examples import `@theengineerscanvas/payment` by name, the package's `exports` map points at `dist/`, and `dist/` is gitignored. The local run only passed because a previous build was still on disk. The first post-release CI run then failed the `package` job for the same reason: `publint` was asked to audit `exports` targets that had never been built.

**Root Cause:** Checks that read build output were being run without a build step, and a local `dist/` masked it. The jobs were validating the working tree, not the repository.

**Resolution:** `tsconfig.examples.json` maps `@theengineerscanvas/payment` to `src/public-api/index.ts` and `/nestjs` to `src/adapters/nestjs/index.ts`. The CI `package` job now runs `bun run build` before `attw` and `publint`. Package resolution is still validated separately by those audits and the dist smoke tests.

**Prevention:** Before claiming a release is green, run the same gate from a clean checkout or temporarily remove `dist/`. Treat build output as absent unless the command explicitly builds it. Source-level API checks and packaged-artifact checks need separate fixtures.

---

## LL-016: A webhook event is not the REST resource

**Problem:** The request was to normalise refund webhooks into the existing `Refund` domain type, which requires `amount: Money` and lifetime timestamps. A live sandbox `refund.created` capture (and the published example) omitted both currency and lifetime timestamps. Filling the entity would have required guessing the currency or making a hidden provider lookup during webhook parsing. Dispute webhooks had the opposite problem: the payload had everything needed, but no live capture existed because the sandbox has no disputes and its trigger CLI cannot emit `dispute.*`.

**Root Cause:** The SDK assumed a webhook event carried the same shape as the resource returned by the REST endpoint. Events are sparse notifications, and provider docs samples are not proof that a live payload has the same fields.

**Resolution:** Refund webhooks expose a narrower `RefundWebhook` projection with optional `amount` only when the payload itself carries currency, while dispute webhooks use the full `Dispute` model against clearly labelled documented fixtures. Both preserve raw data, fail safe by omitting typed data on incomplete/invalid payloads, and make no extra provider calls.

**Prevention:** Capture the real payload before choosing the target domain type. If a provider's mandatory domain fields are absent, model the event's proven subset rather than fabricating values or enriching silently. Keep fixture provenance explicit about documented versus live sources.

---

## LL-017: Self-review is not an independent review

**Problem:** The rc.18 OPay implementation passed types, lint, 424 tests, docs checks, package audits and tarball inspection, then was committed without an independent reviewer. The repository's operating manual lacked the independent-review gate already used by ThinkerVase, so the implementing session's own assumptions were the only review of the payment-path changes.

**Root Cause:** The process relied on implementation self-review and did not require a fresh-context reviewer with a written contract, diff, evidence and falsification questions. A green suite cannot reveal acceptance criteria that the implementer never encoded or misread.

**Resolution:** `AGENTS.md` now imports the ThinkerVase independent-review gate, plan review, communication rules and Definition of Done requirement. `docs/engineering/review-protocol.md` adapts the path-based review tiers and packet procedure to this SDK, and `scripts/review-packet.sh` generates review packets. The rc.18 diff was dispatched to two read-only reviewers before publication.

**Prevention:** For every non-documentation change, generate the packet and dispatch the required reviewers before commit, final response or release. A passing verification suite is evidence for the reviewer, not a substitute for one.
