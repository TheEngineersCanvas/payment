# Task: Phase 7.3 — Agent Readiness

**Date:** 2026-10-16

## Objective

Make the package completely usable by an AI agent that installs it: a machine-first entry point, a machine-readable description of the API surface that cannot drift, a task-by-task cookbook covering every capability, and runnable Next.js examples for the full Bachs flow.

## Summary

Added three artifacts that ship inside the npm tarball. `llms.txt` is the entry point an agent fetches first: invariants, quick start, client surface, provider matrix, environment variables, and absolute links to every document. `public-api.json` is a machine-readable manifest built by **introspecting the real client** — facade method names come from `Object.getOwnPropertyNames` over the live services, provider capabilities come from `client.providers.capabilities(id)`, error codes from `ErrorCode`/`ErrorCategory`, and the Bachs webhook-event tree from the adapter's own normaliser — with a drift test (`tests/contract/public-api-manifest.spec.ts`) that fails whenever the committed file disagrees with the generated one. `docs/agents/cookbook.md` is the completeness guarantee: 12 sections covering setup, one-off and catalog checkouts, webhooks (per-provider signature rules, event table, retries, dedupe), refunds, payouts, products, subscriptions, customers/portal, the error table with retry semantics, offline testing, the capability matrix, and a pitfalls checklist — each rule paired with the failure mode it prevents. On the example side, the Next.js sample gained the full Bachs flow: a verified webhook route, server actions for one-off and subscription checkouts (plus product creation), a `bachs.js` overlay-checkout client component, a session-safe portal redirect, and a `?checkout_id=` success page. `README.md` gained a "For AI agents" section, and `package.json` ships the new artifacts (`files`) and advertises them (`keywords`).

## Files Changed

### New Files (8)

| File | Purpose |
|------|---------|
| `llms.txt` | Agent entry point: invariants, quick start, surface, provider matrix, env vars, doc links |
| `public-api.json` | Generated manifest: facades + introspected methods, provider capabilities, error codes, env vars, webhook events, docs index |
| `scripts/generate-public-api-manifest.ts` | Generator (`bun run scripts/generate-public-api-manifest.ts`) + `buildPublicApiManifest()` for the drift test |
| `tests/contract/public-api-manifest.spec.ts` | 8 tests: byte-equality with the committed manifest, version, client members, facade methods, provider capabilities, error codes, Bachs event mapping, doc paths exist |
| `docs/agents/cookbook.md` | 12-section task cookbook for agents, shipped in the package |
| `examples/nextjs/app/api/webhooks/bachs/route.ts` | Verified Bachs webhook endpoint with event routing |
| `examples/nextjs/app/checkout/bachs/actions.ts` | Server actions: one-off checkout, subscription checkout via cart, recurring product creation |
| `examples/nextjs/app/checkout/bachs/overlay-checkout.tsx` | `bachs.js` overlay checkout client component |
| `examples/nextjs/app/billing/portal/route.ts` | Portal-session redirect (session-derived id, `no-store`) |
| `examples/nextjs/app/billing/success/page.tsx` | `?checkout_id=` receipt page using `payments.verify` |

### Modified Files (8)

| File | Change |
|------|--------|
| `package.json` | `files` ships `llms.txt`, `public-api.json`, `docs/agents/cookbook.md`; keywords add bachs/subscriptions/billing/llm/ai-agent; version `0.1.0-RC12` |
| `src/public-api/version.ts` | `0.1.0-RC12` |
| `README.md` | "For AI agents" section; docs list links the cookbook |
| `examples/README.md` | Bachs flow table; Bachs env vars; tunnel requirement |
| `CHANGELOG.md` | RC12 entry |
| `docs/roadmap/README.md` | Phase 7.3 ✅ |
| `docs/memory/current-state.md` | Sprint, features, status |
| `docs/memory/important-context.md` | Assumption 5: agent artifacts are part of the product and must be regenerated on surface changes |
| `tests/contract/public-api.spec.ts` | Version assertion |

## Design Decisions

1. **The manifest is generated, not written.** Hand-maintained API manifests rot silently; Discord-style drift is exactly the failure that makes an agent confidently wrong. Introspection means adding a facade method fails the build until the manifest is regenerated, and the drift test keeps the committed artifact honest without a build step in CI.
2. **Introspect what can be introspected; verify what cannot.** Method names, capabilities, and error codes come from live objects. Webhook event mappings and environment variables cannot be introspected, so they are curated — and the drift test asserts each curated Bachs event normalises to a real, non-`unknown` type, so a mis-typed entry fails.
3. **The cookbook explains *why*, not just *how*.** Every rule is tied to its failure mode (money floats, re-serialised bodies, redirect-based fulfilment, retry-without-idempotency), because agents reproduce whatever rationale they are given — and an agent that understands the failure mode generalises correctly to cases the cookbook does not cover.
4. **Ship the docs in the tarball.** An agent in a consumer project has `node_modules/@TheEngineersCanvas/payment`, not this repo. `files` therefore includes `llms.txt`, `public-api.json`, and the cookbook; the docs' `url` fields point at GitHub so the deep links still work.
5. **Examples are part of the agent surface.** The Next.js files are the executable version of the cookbook, including the non-obvious parts agents get wrong: raw-body webhooks, webhook-driven fulfilment even when using the overlay, session-derived portal ids, and the `checkout_id` handoff.

## API Changes

None at runtime. No new exports, no changed signatures — `llms.txt`, `public-api.json`, and the cookbook are additive packaging, and the version bump reflects the shipped artifact set.

## Database Changes

None.

## Security Review

- **Agent docs contain no credentials** — only variable names, and a checklist entry that portal URLs and secrets must never be logged.
- **The generated manifest exposes no secrets**: provider ids, capability flags, error codes, and event names only. It is safe to serve or commit.
- **The portal example derives the customer id from a session**, with an explicit comment that a query parameter would let any visitor open another customer's billing page.
- **The webhook example returns 401 on verification failure, 2xx on success**, matching Bachs retry semantics (5xx for own-failure is documented in comments).
- **No new runtime code**, so no new attack surface.

## Testing Guide

```bash
bun run check-types   # 0 errors
bun run lint          # 0 errors
bun run test          # 292 passing, 6 skipped
bun run test:dist     # build + dist smoke tests
bun run scripts/generate-public-api-manifest.ts   # regenerate after any surface change
npm pack --dry-run    # confirm llms.txt, public-api.json, docs/agents/cookbook.md ship
```

### New Tests

| Test file | Tests | Coverage |
|-----------|-------|----------|
| `tests/contract/public-api-manifest.spec.ts` | 8 | Manifest byte-equality with generation, version, all ten client members, real facade method names, both providers + capabilities, error codes and categories, Bachs event → normalised mapping, documentation paths exist on disk |

### Manual Testing

1. `npm pack` then `tar -tzf *.tgz | grep -E "llms.txt|public-api.json|cookbook"` — all three present.
2. In a scratch consumer project, ask an agent to "take a payment and fulfil on the webhook with @TheEngineersCanvas/payment" using only `node_modules` — it should find `llms.txt` → cookbook and produce raw-body verification without prompting.
3. Change a facade method locally, run `bun run test` — the manifest test must fail until the generator is re-run; that is the drift guard working.

## Risks

- **Curated blocks can still rot.** Webhook events and environment variables are curated; the event list is drift-tested against the normaliser, but new environment variables are not detectable. Mitigation: the assumption is recorded in `important-context.md`.
- **Overlay example is not compiled in CI** — examples are not part of the build. The `BachsGlobal` interface documents the script's shape; a Bachs.js breaking change would surface at runtime in a consumer project.

## Future Improvements

- Wire manifest generation into `scripts/verify-build.sh` so a stale committed manifest fails `prepublishOnly` without relying on the test suite.
- Emit `public-api.json` into `dist/` so it can be imported programmatically (`@TheEngineersCanvas/payment/public-api.json`).
- Optional MCP server package (deferred by decision): read tools by default, gated write tools (create checkout, refund) behind a policy file.

## Suggested Git Commit

```
docs(agents): make the package completely legible to installing agents

- llms.txt entry point (invariants, quick start, surface, provider matrix)
- public-api.json generated by client introspection + 8-test drift guard
- docs/agents/cookbook.md: 12 sections covering every capability, shipped
  in the tarball alongside the manifest and llms.txt
- Next.js examples for the full Bachs flow: verified webhook route, one-off
  and subscription checkout actions, bachs.js overlay, portal redirect,
  checkout_id success page
- README "For AI agents"; package files/keywords; v0.1.0-RC12
```
