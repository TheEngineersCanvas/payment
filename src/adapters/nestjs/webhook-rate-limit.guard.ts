import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from "@nestjs/common";

/**
 * Injection token for {@link WebhookRateLimitOptions}.
 *
 * Provided by {@link PaymentModule} when `rateLimit` is configured.
 */
export const WEBHOOK_RATE_LIMIT_OPTIONS = "TEC_PAYMENT_WEBHOOK_RATE_LIMIT_OPTIONS";

/**
 * Options for {@link WebhookRateLimitGuard}.
 */
export interface WebhookRateLimitOptions {
  /**
   * Maximum number of allowed requests per IP within `ttlMs`.
   */
  readonly limit: number;
  /**
   * Window length in milliseconds.
   */
  readonly ttlMs: number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 10_000;

/**
 * Zero-dependency in-memory fixed-window rate limiter for the webhook
 * endpoint.
 *
 * Keys on `req.ip`, returning `429 Too Many Requests` once a client
 * exceeds `limit` requests within `ttlMs`. Expired buckets are swept
 * lazily when the map grows, so memory stays bounded without a timer.
 *
 * @remarks
 * In-memory state is per-process: with multiple application instances
 * the effective limit is `limit * instances`. Deployments needing a
 * shared limiter should place a reverse-proxy rate limit in front of
 * the webhook path instead.
 */
@Injectable()
export class WebhookRateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, RateLimitBucket>();

  private readonly options: WebhookRateLimitOptions;

  constructor(
    @Inject(WEBHOOK_RATE_LIMIT_OPTIONS) options: WebhookRateLimitOptions,
  ) {
    if (!Number.isInteger(options.limit) || options.limit <= 0) {
      throw new TypeError(`rateLimit.limit must be a positive integer, got ${options.limit}`);
    }
    if (!Number.isInteger(options.ttlMs) || options.ttlMs <= 0) {
      throw new TypeError(`rateLimit.ttlMs must be a positive integer, got ${options.ttlMs}`);
    }
    this.options = options;
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ ip?: string }>();
    const key = request.ip ?? "unknown";
    const now = Date.now();

    this.sweep(now);

    const bucket = this.buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.options.ttlMs });
      return true;
    }

    if (bucket.count >= this.options.limit) {
      throw new HttpException("Too many webhook requests", HttpStatus.TOO_MANY_REQUESTS);
    }

    bucket.count += 1;
    return true;
  }

  private sweep(now: number): void {
    if (this.buckets.size < MAX_BUCKETS) {
      return;
    }

    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key);
      }
    }

    // Still at capacity: under a distributed flood, evict the buckets that
    // expire soonest (the oldest windows) down to 90% so memory stays bounded.
    if (this.buckets.size < MAX_BUCKETS) {
      return;
    }

    const overflow = this.buckets.size - Math.floor(MAX_BUCKETS * 0.9);
    const oldest = [...this.buckets.entries()]
      .sort((a, b) => a[1].resetAt - b[1].resetAt)
      .slice(0, overflow);

    for (const [key] of oldest) {
      this.buckets.delete(key);
    }
  }
}
