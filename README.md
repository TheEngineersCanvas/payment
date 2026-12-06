# @theengineerscanvas/payment

Framework-agnostic payment abstraction SDK by TheEngineersCanvas.

Provider-agnostic TypeScript SDK for payment processing. One API, any provider.

## Install

The package is public on npm, so no registry token or `.npmrc` is required.

```bash
bun add --exact @theengineerscanvas/payment@0.1.0-rc.16
```
or
```bash
npm install --save-exact @theengineerscanvas/payment@0.1.0-rc.16
```

> **Pre-1.0.** Release candidates use the semver form `0.1.0-rc.N`. RC16 is the
> current `latest`; later RCs are published under the `next` dist-tag until
> 1.0.0. Pin the exact version — breaking changes are allowed between RCs. Only
> the exports of `src/public-api/index.ts` are protected by the versioning
> policy, and the provider adapters are validated against recorded contracts
> plus the Paystack test mode; see [docs/versioning.md](docs/versioning.md).

## Quickstart

```ts
import { createPaymentClient, Money, Currency, PaymentReference } from "@theengineerscanvas/payment";

const tec = createPaymentClient({
  providers: {
    paystack: { secretKey: process.env.PAYSTACK_SECRET_KEY! },
  },
  defaultProvider: "paystack",
});

// Currency is a validator factory with enum-style constants:
// Currency.NGN  — pre-validated constant
// Currency("NGN") — validated at runtime (throws on invalid input)

// Initialize a payment
const result = await tec.payments.initialize({
  amount: Money({ amount: 500000, currency: "NGN" }), // 5,000.00 NGN in kobo
  reference: PaymentReference("order-9001"),
  customer: { kind: "new", email: "customer@example.com" },
  callbackUrl: "https://myapp.com/verify",
});

if (result.ok) {
  redirect(result.value.authorizationUrl);
}

// Verify
const verified = await tec.payments.verify(PaymentReference("order-9001"));

// Events
tec.events.on("payment.succeeded", (event) => {
  console.log("Payment succeeded:", event.payment.reference);
});

// Webhooks (Express example)
app.post("/webhooks/payment", express.raw({ type: "application/json" }), async (req, res) => {
  const result = await tec.webhooks.receive({
    rawBody: req.body,
    signature: req.headers["x-paystack-signature"] as string,
    headers: req.headers as Record<string, string>,
  });
  if (!result.ok) return res.status(401).json({ error: result.error.message });
  res.json({ received: true });
});

// Refunds
const refundResult = await tec.refunds.create({
  paymentId: "3811142484",
  reason: "Customer requested refund",
});

// Health
const health = await tec.health();

// Transfers
const banks = await tec.transfers.listBankCodes(Currency("NGN"));
const resolved = await tec.transfers.resolveAccount({
  accountNumber: "0123456789",
  bankCode: "044",
  currency: Currency("NGN"),
});
const recipient = await tec.transfers.createRecipient({
  name: "John Doe",
  accountNumber: "0123456789",
  bankCode: "044",
  currency: Currency("NGN"),
});
if (!recipient.ok) throw recipient.error;

const transfer = await tec.transfers.initiate({
  amount: Money({ amount: 1000000, currency: "NGN" }),
  recipientCode: recipient.value.code,
  reference: "payout_2026_10_17_0012", // Paystack requires 16-50 chars: [a-z0-9-_]
  reason: "Monthly payout",
  currency: Currency("NGN"),
});
```

### NestJS

```ts
import { PaymentModule } from "@theengineerscanvas/payment/nestjs";

@Module({
  imports: [
    PaymentModule.forRoot({
      providers: {
        paystack: { secretKey: process.env.PAYSTACK_SECRET_KEY! },
      },
      defaultProvider: "paystack",
    }),
  ],
})
export class AppModule {}
```

**Async configuration** (e.g. from `@nestjs/config`):

```ts
PaymentModule.forRootAsync({
  imports: [ConfigModule],
  useFactory: (config: ConfigService) => ({
    providers: {
      paystack: { secretKey: config.getOrThrow("PAYSTACK_SECRET_KEY") },
    },
    logger: new NestLoggerAdapter("PaymentClient"),
  }),
  inject: [ConfigService],
});
```

Then inject `PaymentService` (idiomatic) or the raw client via `@Inject(TEC_PAYMENT_CLIENT)`:

```ts
import { PaymentService } from "@theengineerscanvas/payment/nestjs";

@Injectable()
export class MyService {
  constructor(private readonly tec: PaymentService) {}

  async createPayment() {
    const result = await this.tec.payments.initialize({ ... });
  }
}
```

**Webhooks:** The module registers a `WebhookController` at `POST /webhooks/payment`
by default. To use it **you must enable raw body capture** in `main.ts`:

```ts
const app = await NestFactory.create(AppModule, { rawBody: true });
```

Without this, `req.rawBody` is `undefined` and webhook signature verification
will fail silently. To disable the built-in controller and provide your own:

```ts
// main.ts — disable built-in controller
@Module({
  imports: [
    PaymentModule.forRoot(config, { registerWebhookController: false }),
  ],
})
export class AppModule {}

// custom webhook controller with explicit constructor forwarding
import { WebhookController, TEC_PAYMENT_CLIENT } from "@theengineerscanvas/payment/nestjs";
import type { PaymentClient } from "@theengineerscanvas/payment";

@Controller("webhooks/my-path")
export class MyController extends WebhookController {
  constructor(@Inject(TEC_PAYMENT_CLIENT) client: PaymentClient) {
    super(client);
  }
}
```

**Rate limiting** — built in, zero dependencies:

```ts
PaymentModule.forRoot(config, {
  rateLimit: { limit: 30, ttlMs: 60_000 }, // max 30 requests / 60s per IP
});
```

The limiter is an in-memory fixed-window guard keyed by `req.ip`, returning
`429 Too Many Requests` once a client exceeds the limit. State is
per-process — multi-instance deployments should rate limit at the reverse
proxy instead.

See `examples/nestjs/throttled-webhook.ts` for the full example.

**Custom webhook path:**

```ts
PaymentModule.forRoot(config, { webhookPath: "hooks/paystack" });
```

## Supported Providers

| Provider | Status |
|----------|--------|
| Paystack | Live — payments, webhooks, refunds, transfers |
| Bachs | Sandbox-validated — payments (hosted checkout, one-off and catalog), webhooks, refunds, payouts, products, subscriptions, customers, portal sessions. End-to-end live validation is the 1.0 gate; the adapters follow the published OpenAPI schema (see `docs/bachs-guide.md`) |

## For AI agents

This package is built to be used by coding agents without guesswork. Three artifacts ship inside the package:

| Artifact | What it is |
|----------|------------|
| [`llms.txt`](llms.txt) | Entry point: invariants, quick start, client surface, provider matrix, links to every doc |
| [`public-api.json`](public-api.json) | Machine-readable surface — facades and their methods, provider capabilities, error codes, environment variables, webhook events. Generated by introspection and drift-tested in CI |
| [`docs/agents/cookbook.md`](docs/agents/cookbook.md) | Task-by-task recipes for every capability, plus an errors table and a pitfalls checklist |

The five rules that matter most: money is **minor units**; branch on `result.ok`; fulfil from **webhooks** (raw body required for verification); references and idempotency keys are **app-owned**; capability calls return `UnsupportedProviderError` instead of throwing.

## Documentation

- **[Public API Reference](docs/public-api.md)** — Complete type and method reference
- **[Agent Cookbook](docs/agents/cookbook.md)** — Recipes for every capability (also in the package)
- **[Bachs Integration Guide](docs/bachs-guide.md)** — Checkout, webhooks, refunds, payouts, subscriptions for Bachs
- **[Architecture](docs/architecture.md)** — Hexagonal architecture overview
- **[Security](docs/security.md)** — Threat model, webhook verification, secret handling
- **[Extension Guide](docs/extension-guide.md)** — Adding providers, custom components
- **[Provider Guide](docs/provider-guide.md)** — Implementing a new provider adapter
- **[Migration Guide](docs/migration-guide.md)** — Migrating from direct provider SDK usage
- **[Versioning](docs/versioning.md)** — Semantic versioning and stability guarantees
- **[Performance](docs/performance.md)** — Performance characteristics and benchmarks
- **[Concurrency](docs/concurrency.md)** — Thread safety and concurrency model
- **[API Stability](docs/api-stability.md)** — Public API guarantees and deprecation policy
- **[Bachs Sandbox Validation](docs/bachs-sandbox-validation.md)** — Runbook for the live sandbox: probes, integration suite, full lifecycle, webhook endpoint setup, and what the last run proved
- **[Integration Checklist](docs/integration-checklist.md)** — Production checklist for a Bachs + NGN + Next.js app: preflight, runtime requirements, webhook/refund rules, go-live order

## Examples

- [Next.js (App Router)](examples/nextjs/route.ts)
- [Hono](examples/hono/index.ts)
- [Express](examples/express/index.ts)
- [NestJS](examples/nestjs/)

## Key Features

- **One API, any provider.** Switch providers without changing application code.
- **Zero runtime dependencies.** `crypto`, `fetch`, `URL` — nothing else.
- **Result-over-exceptions.** `Result<T, E>` discriminated unions for type-safe error handling.
- **Branded primitives.** `Money`, `PaymentReference`, `Provider` validated at construction.
- **Domain events.** In-process pub/sub for reacting to payment state changes.
- **Framework-agnostic.** Works with Next.js, Hono, Express, NestJS, or any Node.js framework.
- **TypeScript-first.** Full type safety with discriminated unions and exhaustive pattern matching.

## Testing

The SDK ships `MockHttpClient` and `createMockClient()` for integration testing
without hitting the live provider API:

```ts
import { createMockClient, Money, PaymentReference } from "@theengineerscanvas/payment";

const { client, http } = createMockClient();

http
  .on("POST", "transaction/initialize", {
    status: 200,
    body: JSON.stringify({
      status: true, message: "ok",
      data: { authorization_url: "https://checkout.example.com", access_code: "ACC_mock", reference: "ref-1" },
    }),
  })
  .on("GET", "transaction/verify", {
    status: 200,
    body: JSON.stringify({
      status: true, message: "ok",
      data: { id: 9999, status: "success", reference: "ref-1", amount: 500000, currency: "NGN", channel: "card",
              customer: { id: 1, email: "test@test.com" },
              paid_at: "2026-07-20T10:00:00.000Z", created_at: "2026-07-20T09:55:00.000Z", updated_at: "2026-07-20T10:00:00.000Z",
              authorization: null, gateway_response: "Successful", metadata: null, fees: null, fees_split: null },
    }),
  });

const result = await client.payments.initialize({
  amount: Money({ amount: 500000, currency: "NGN" }),
  reference: PaymentReference("ref-1"),
  customer: { kind: "new", email: "test@test.com" },
});
```

See [Migration Guide — Testing with Mocks](docs/migration-guide.md#testing-with-mocks) for full details
including webhook testing and NestJS integration tests.

## Development

```bash
bun install
bun run check-types    # tsc --noEmit
bun run lint           # ESLint with architectural boundaries
bun run test           # vitest (unit + contract + integration)
bun run test:coverage  # vitest with v8 coverage
bun run build          # tsup (ESM + CJS + d.ts)
bun run verify         # Full pipeline: types → lint → test → build
```

## Release

Releases are published to public npm. Push a `v*` tag to run
`.github/workflows/release.yml`; the workflow verifies the tag against
`package.json`, runs the full verification pipeline, and publishes with
provenance. The first RC is published manually; see
`scripts/publish-checklist.sh`.

## Version Policy

This project follows [Semantic Versioning](https://semver.org). Only exports from `src/public-api/index.ts` carry backward-compatibility guarantees. See [docs/versioning.md](docs/versioning.md) for details.

## License

Apache License 2.0 — see [LICENSE](LICENSE). Copyright TheEngineersCanvas.
