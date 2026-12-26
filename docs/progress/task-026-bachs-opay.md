# Task 026 — First-class Bachs Pay with OPay support (RC18)

- **Date:** 2026-12-26
- **Status:** Complete — published as `0.1.0-rc.18` under npm `next`; clean-room install verified

## Objective

Add first-class support for Bachs "Pay with OPay" (`NGN_OPAY`) through the public
`PaymentChannel` contract, Bachs capabilities, checkout request mapping, reverse payment
mapping, preflight reporting and documentation, without changing existing channel behaviour.

## Summary

- Added the `"opay"` literal to `PaymentChannel` and to Bachs `supportedChannels`.
- Extracted checkout corridor resolution into `bachs-corridors.ts`. NGN OPay resolves to
  `NGN_OPAY`; explicit OPay requests on non-NGN amounts, catalog/no-amount-currency requests
  and unmappable corridors return `ValidationError` before any HTTP request.
- Combined restrictions stay explicit: `["opay", "bank_transfer"]` maps to
  `NGN_OPAY` plus `NGN_BANK_TRANSFER`; `["opay"]` sends only `NGN_OPAY`.
- Reverse mapping handles `OPAY`, `NGN_OPAY`, any `*_OPAY`, and list-item
  `{ type: "ngn_opay" }` shapes across verify, fetch and list projections.
- Preflight reports `NGN_OPAY` from `enabled_payment_methods`. OPay remains optional by
  default; `--require-opay` makes a missing/disabled method blocking.
- Updated active docs, release metadata and project memory for `0.1.0-rc.18`.
- **Published on npm as `0.1.0-rc.18` under `next`** by the successful Release workflow
  (`51957200357`) for tag `v0.1.0-rc.18`; registry and clean-room CJS/ESM installs verified.

## Files Changed

- `src/domain/payment/payment-channel.ts`
- `src/infrastructure/providers/bachs/bachs-corridors.ts` (new) and its test
- `src/infrastructure/providers/bachs/bachs-adapter.ts`
- `src/infrastructure/providers/bachs/bachs-mapper.ts` and its test
- `scripts/bachs-preflight.ts`, `scripts/bachs-preflight-opay.ts` (new)
- `tests/contract/bachs-contract.spec.ts`
- `tests/contract/public-api.spec.ts`
- `tests/unit/bachs-preflight-opay.spec.ts` (new)
- Active docs: `README.md`, `llms.txt`, `docs/bachs-guide.md`,
  `docs/public-api.md`, `docs/agents/cookbook.md`,
  `docs/integration-checklist.md`, `docs/migration-guide.md`,
  `docs/versioning.md`, `examples/README.md`, `CHANGELOG.md`
- Project memory: `docs/memory/current-state.md`,
  `docs/memory/important-context.md`
- Release metadata: `package.json`, `src/public-api/version.ts`, `public-api.json`

## Design Decisions

- OPay is the only fail-closed channel. Other channels retain the existing best-effort
  corridor mapping and unrestricted fallback so existing callers are not broken.
- An explicit OPay request fails the whole checkout if OPay cannot be mapped; it never sends
  a partial or unrestricted request.
- A pure resolver returns a discriminated result so the adapter translates invalid cases to
  `ValidationError` with safe metadata and no network call.
- OPay is detected in reverse mapping before broad prefix rules because every `*_OPAY`
  value must map to `opay`.
- No local refund prohibition was added. Bachs remains authoritative; the non-refundable
  rule is documented.

## API Changes

- `PaymentChannel` includes `"opay"`.
- Bachs `ProviderCapabilities.supportedChannels` includes `"opay"`.
- No new public methods or exports. `public-api.json` regenerated.

## Database Changes

None. The SDK is stateless.

## Security Review

- Validation failures are returned before `httpClient.send()`, so an explicit OPay request
  cannot accidentally offer all enabled corridors.
- Error messages and metadata contain only channel, reason and currency; no secrets.
- No new HTTP endpoints, authentication paths or runtime dependencies.
- OPay non-refundability is documented so callers do not promise unsupported refunds.

## Testing Guide

```bash
bun run check-types
bun run lint
bun run test
bun run check:docs
bun run verify
```

Manual preflight checks:

```bash
# OPay optional: NGN_OPAY disabled is informational and does not affect exit status.
BACHS_SECRET_KEY=sk_sandbox_... bun run bachs:preflight

# OPay required: NGN_OPAY disabled is a blocking failure.
BACHS_SECRET_KEY=sk_sandbox_... bun run bachs:preflight -- --require-opay
```

SDK checks:

- `client.payments.initialize` with NGN amount and `channels: ["opay"]` sends
  `payment_method_types: ["NGN_OPAY"]` only.
- The same call with a USD amount or a catalog cart returns `ValidationError` and performs no
  HTTP request.
- `channels: ["opay", "bank_transfer"]` sends both NGN corridors explicitly.

## Release Verification

- Release workflow run `51957200357` for `v0.1.0-rc.18` (`7820e94`) completed with `success`
  and published through npm trusted publishing. The earlier local manual publish attempt
  stopped at `EOTP` and uploaded nothing.
- Registry: `npm view @theengineerscanvas/payment version dist-tags` → version
  `0.1.0-rc.17`; `next=0.1.0-rc.18`, `latest=0.1.0-rc.17`. Tarball:
  `https://registry.npmjs.org/@theengineerscanvas/payment/-/payment-0.1.0-rc.18.tgz`.
- Clean-room exact install in an empty directory:
  `bun add --exact @theengineerscanvas/payment@0.1.0-rc.18`.
  - CJS require: `VERSION = "0.1.0-rc.18"`, Bachs capability `opay = true`.
  - ESM import: `VERSION = "0.1.0-rc.18"`, Bachs capability `opay = true`.

## Independent Review

Dispatch 2026-12-26T12:25Z · two read-only reviewers (correctness/security and tests/docs) · 1 high / 1 medium / 4 low after dedupe · 0 false positives.

- **High:** active docs claimed rc.18 was already published and registry-verified. Corrected to pending before release, then updated after workflow publication and clean-room verification.
- **Medium:** preflight optional/required exit behaviour had no committed test. Extracted `opayPreflightLevel` and `preflightExitCode` into `scripts/bachs-preflight-opay.ts` and added unit tests for enabled/disabled, `--strict`, required failure and exit precedence.
- **Low:** removed a vacuous open-union `"opay"` assignment test; corrected the stale 12-check preflight summary; completed the Files Changed list; corrected stale `latest` memory text.
- **No findings** in corridor mapping, adapter validation/HTTP ordering, reverse mapping, provider contract tests, capability metadata or version metadata. The reviewers confirmed no counterexample for any explicit OPay request reaching Bachs unrestricted.

## Risks

- Live OPay checkout/refund behaviour depends on the merchant account having `NGN_OPAY`
  enabled; preflight verifies enablement but does not create a payment.
- The tag push triggers the Release workflow, which published this version through trusted
  publishing after the local manual attempt was blocked by OTP. Future releases should use
  one publication path rather than racing manual publish against the workflow.

## Future Improvements

- Optional live sandbox validation of an NGN_OPAY checkout once the account supports it.

## Related Tasks

- Task 020 (Bachs provider), Task 022/023 (public npm release), Task 025 (RC17 webhooks).

## Suggested Git Commit

`feat(bachs): add first-class Pay with OPay support`
