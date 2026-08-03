import { Module } from "@nestjs/common";
import { PaymentModule } from "@TheEngineersCanvas/payment/nestjs";

/**
 * Rate-limited webhook controller using the SDK's built-in
 * zero-dependency limiter.
 *
 * Passing `rateLimit` to {@link PaymentModule.forRoot} attaches an
 * in-memory fixed-window guard to the built-in `WebhookController`
 * (keyed by `req.ip`, `429` once exceeded). No `@nestjs/throttler`
 * installation required.
 *
 * @example
 * ```ts
 * @Module({
 *   imports: [
 *     PaymentModule.forRoot(
 *       { providers: { paystack: { secretKey: "sk_test_..." } } },
 *       { rateLimit: { limit: 30, ttlMs: 60_000 } },
 *     ),
 *   ],
 * })
 * export class AppModule {}
 * ```
 *
 * @remarks
 * The limiter is per-process in-memory state. For multi-instance
 * deployments, rate limit at the reverse proxy instead.
 */
export class RateLimitedWebhookModule {
  static forRoot() {
    return PaymentModule.forRoot(
      { providers: { paystack: { secretKey: "sk_test_..." } } },
      { rateLimit: { limit: 30, ttlMs: 60_000 } },
    );
  }
}
