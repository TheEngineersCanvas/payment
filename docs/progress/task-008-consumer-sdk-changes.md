# Task: Consumer SDK Changes (Kotya Requests)

**Date:** 2026-08-03

## Objective

Implement the three change requests raised by the Kotya consumer integration (researched against Kotya's `ResolveBankAccountResponseDto`, payout processor, and webhook needs) so Kotya can integrate the SDK.

## Summary

1. `ResolveAccountResult` now surfaces `accountNumber` (required) and `bankId` (optional) in addition to `accountName` — the Paystack adapter previously discarded `account_number` and `bank_id`.
2. The built-in NestJS `WebhookController` default path was renamed from `webhooks/tec` to `webhooks/payment` (breaking, pre-1.0).
3. A zero-dependency in-memory `WebhookRateLimitGuard` was added, wired via `PaymentModuleOptions.rateLimit: { limit, ttlMs }` — opt-in, keyed by `req.ip`, returns 429 on excess.
4. `Transfer` now carries the provider transfer code via optional `transferCode` (Paystack `transfer_code`, e.g. `TRF_...`).

## Files Changed

### Source

| File | Change |
|------|--------|
| `src/application/ports/payment-provider.ts` | `ResolveAccountResult` + `accountNumber: string`, `bankId?: number` |
| `src/infrastructure/providers/paystack/paystack-adapter.ts` | `resolveAccount` maps `account_number` + `bank_id` |
| `src/domain/transfer/transfer.ts` | `Transfer` + `transferCode?: string` |
| `src/infrastructure/providers/paystack/paystack-transfer-mapper.ts` | Both transfer builders surface `transferCode: data.transfer_code` |
| `src/adapters/nestjs/constants.ts` | `DEFAULT_WEBHOOK_PATH` = `"webhooks/payment"` |
| `src/adapters/nestjs/webhook.controller.ts` | JSDoc path update |
| `src/adapters/nestjs/webhook-rate-limit.guard.ts` | **New:** `WebhookRateLimitGuard` (fixed window, `req.ip` key, 429, lazy sweep) + `WEBHOOK_RATE_LIMIT_OPTIONS` token |
| `src/adapters/nestjs/payment.module.ts` | `rateLimit?` on both options interfaces; dynamic controller applies `@UseGuards` when set; provides options token |
| `src/adapters/nestjs/index.ts` | Exports guard, options token, options type |

### Tests

| File | Change |
|------|--------|
| `src/adapters/nestjs/payment.module.test.ts` | Path assertion → `webhooks/payment`; rateLimit registration/omission tests; DI compile + 429 test; 5 guard unit tests (limit, 429, per-IP, window reset, invalid config) |
| `src/infrastructure/providers/paystack/paystack-transfer-mapper.test.ts` | `transferCode` assertions on success/failed/reversed/list fixtures |
| `tests/contract/public-api.spec.ts` | `ResolveAccountResult` + `Transfer.transferCode` type-member tests; VERSION → RC7 |

### Docs & Examples

| File | Change |
|------|--------|
| `README.md` | Webhook path → `/webhooks/payment`; rate limiting section rewritten to built-in `rateLimit`; express example path |
| `docs/public-api.md` | `ResolveAccountResult` + `Transfer` blocks updated |
| `docs/security.md`, `docs/migration-guide.md` | Example paths; migration guide gains "NestJS webhook path renamed" + "Built-in rate limiting" sections |
| `examples/express/index.ts`, `examples/hono/index.ts` | Path → `/webhooks/payment` |
| `examples/nextjs/app/api/webhooks/` | Route folder renamed `tec` → `payment` (git mv) |
| `examples/README.md` | Route handler path |
| `examples/nestjs/throttled-webhook.ts` | Rewritten to demonstrate built-in `rateLimit` |
| `CHANGELOG.md` | `[0.1.0-RC7]` entry (breaking path note, new fields, rate limiting) |
| `docs/memory/current-state.md`, `docs/roadmap/README.md` | RC7 sprint + completed row |

## Design Decisions

1. **Options A: zero-dependency guard** — a fixed-window in-memory limiter inside the SDK, no `@nestjs/throttler` peer dep. Consumers get rate limiting with zero setup; multi-instance deployments documented to rate limit at the reverse proxy.
2. **DI token for options** — `@UseGuards` classes are auto-registered as injectables, so Nest instantiates the guard directly; options are injected via `WEBHOOK_RATE_LIMIT_OPTIONS` token (standard Nest pattern), not a factory provider.
3. **`bankId` optional** — port stays provider-agnostic (Paystack returns `bank_id`; future providers may not). Kotya coalesces with `?? null`.
4. **`transferCode` optional** — domain stays provider-agnostic; Paystack always supplies it in practice.
5. **Rate limiting opt-in** — no behavior change for existing consumers; CHANGELOG marks path rename as breaking.

## API Changes

- `ResolveAccountResult`: `+ accountNumber: string`, `+ bankId?: number`
- `Transfer`: `+ transferCode?: string`
- `PaymentModuleOptions` / `PaymentModuleAsyncOptions`: `+ rateLimit?: { limit: number; ttlMs: number }`
- `nestjs` subpath exports: `+ WebhookRateLimitGuard`, `+ WEBHOOK_RATE_LIMIT_OPTIONS`, `+ WebhookRateLimitOptions` (type)
- `DEFAULT_WEBHOOK_PATH`: `"webhooks/tec"` → `"webhooks/payment"` (**breaking**)

## Security Review

- Webhook abuse mitigated: fixed-window limiter returns `429 Too Many Requests`; keyed per IP.
- Guard never logs IPs or request bodies; config validated (positive integers) at construction.
- Rate limit state is in-memory only — documented per-process limitation.
- No new dependencies introduced; no secrets touched.

## Testing Guide

```bash
bun run check-types  # tsc --noEmit
bun run lint          # ESLint with boundary enforcement
bun run test          # vitest (148 tests)
```

### Manual Testing

1. **Rate limiting:** `PaymentModule.forRoot(config, { rateLimit: { limit: 2, ttlMs: 60_000 } })` — send 3 webhook POSTs from one IP; 3rd returns 429. Different IPs are counted independently.
2. **Path rename:** register module with no options; controller mounts at `POST /webhooks/payment`. Pass `webhookPath: "webhooks/tec"` to restore old path.
3. **resolveAccount:** mock `GET /bank/resolve` — result now includes `accountNumber` and `bankId`.
4. **transfers.initiate/fetch/list:** result includes `transferCode` (e.g. `TRF_...`).

## Risks

- Path rename is breaking for consumers using the default; mitigated via explicit `webhookPath` option and migration-guide section.
- Per-process limiter state — documented; reverse-proxy guidance included.

## Future Improvements

- Sliding-window limiter with configurable storage (e.g. Redis) for multi-instance deployments.

## Related Tasks

- task-005 (6.1), task-006 (6.2), task-007 (6.3) — prior RC phases

## Suggested Git Commit

```
feat(nestjs): add built-in webhook rate limiting, rename default path, enrich transfer/account types

- ResolveAccountResult gains accountNumber + optional bankId
- Transfer gains optional transferCode (Paystack transfer_code)
- DEFAULT_WEBHOOK_PATH: webhooks/tec -> webhooks/payment (breaking)
- New zero-dep WebhookRateLimitGuard wired via rateLimit option (opt-in, 429 per IP)
- Examples, README, migration guide, public-api docs updated
- 10 new tests (guard + module + contract)
- Bump to 0.1.0-RC7
```
