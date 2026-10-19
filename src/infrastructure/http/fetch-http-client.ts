import type { HttpClient, HttpRequest, HttpResponse } from "../../application/ports/http-client.js";
import type { Logger } from "../../application/ports/logger.js";
import { ok, err, type Result } from "../../shared/result/result.js";
import type { PaymentError } from "../../errors/payment-error.js";
import { NetworkError } from "../../errors/network-error.js";
import { TimeoutError } from "../../errors/timeout-error.js";
import { ProviderUnavailableError } from "../../errors/provider-unavailable-error.js";
import {
  ProviderError,
  ProviderBadRequestError,
  ProviderUnauthorizedError,
  ProviderNotFoundError,
  ProviderConflictError,
  ProviderRateLimitError,
} from "../../errors/provider-error.js";
import type { Provider } from "../../domain/provider/provider.js";
import { computeRetryDelayMs, parseRetryAfterMs } from "./retry-policy.js";

const IDEMPOTENT_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD"]);
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 1;

/** Minimal structural view of response headers, so no DOM/undici types leak in. */
interface ResponseHeadersLike {
  get(name: string): string | null;
}

export interface FetchHttpClientConfig {
  readonly baseUrl?: string;
  readonly defaultTimeoutMs?: number;
  /** Retries for idempotent requests. Defaults to 1. */
  readonly maxRetries?: number;
  /** Base delay before a retry, before jitter. Defaults to 500 ms. */
  readonly retryBaseDelayMs?: number;
  readonly correlationId?: string;
  readonly provider?: Provider;
  readonly logger?: Logger;
}

export class FetchHttpClient implements HttpClient {
  private readonly baseUrl?: string;
  private readonly defaultTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs?: number;
  private readonly correlationId?: string;
  private readonly provider?: Provider;
  private readonly logger?: Logger;

  constructor(config: FetchHttpClientConfig = {}) {
    this.baseUrl = config.baseUrl;
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.retryBaseDelayMs = config.retryBaseDelayMs;
    this.correlationId = config.correlationId;
    this.provider = config.provider;
    this.logger = config.logger;
  }

  async send(request: HttpRequest): Promise<Result<HttpResponse, PaymentError>> {
    const builtUrl = this.tryBuildUrl(request.url);
    if (!builtUrl.ok) return builtUrl;
    const url = builtUrl.value;

    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const isRetryable = request.isRetryable ?? IDEMPOTENT_METHODS.has(request.method);

    let lastError: PaymentError | undefined;

    const maxAttempts = isRetryable ? 1 + this.maxRetries : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0) {
        const delayMs = computeRetryDelayMs({
          retryAfterMs: retryAfterFromError(lastError),
          baseDelayMs: this.retryBaseDelayMs,
        });
        this.logger?.debug("retrying HTTP request", {
          method: request.method,
          url,
          attempt: String(attempt),
          delayMs,
        });
        await sleep(delayMs);
      }

      const result = await this.attempt(request, url, timeoutMs, attempt);
      if (result.ok) return result;

      lastError = result.error;

      if (!isRetryable || !isRetryableError(lastError)) {
        return result;
      }
    }

    this.logger?.error("HTTP request failed after retries", lastError, {
      method: request.method,
      url,
    });

    return err(lastError!);
  }

  private async attempt(
    request: HttpRequest,
    url: string,
    timeoutMs: number,
    _attempt: number,
  ): Promise<Result<HttpResponse, PaymentError>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...request.headers,
      };

      if (request.correlationId) {
        headers["X-TEC-Correlation-Id"] = request.correlationId;
      }

      if (request.idempotencyKey) {
        headers["Idempotency-Key"] = request.idempotencyKey;
      }

      const response = await fetch(url, {
        method: request.method,
        headers,
        body: request.body,
        signal: controller.signal,
        // API endpoints must not redirect: a 30x can point at http:// (breaking
        // the HTTPS-only rule) or at another origin. Surface it as an error.
        redirect: "manual",
      });

      const body = await response.text();

      if (response.status >= 300 && response.status < 400) {
        return err(new ProviderError(
          `Provider responded with a redirect (${response.status}); redirects are not followed`,
          {
            provider: this.provider,
            providerCode: String(response.status),
            httpStatus: response.status,
            isRetryable: false,
            meta: { url, status: response.status },
          },
        ));
      }

      if (!response.ok) {
        return this.mapError(response.status, body, url, response.headers);
      }

      const respHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        respHeaders[key] = value;
      });

      return ok({
        status: response.status,
        headers: respHeaders,
        body,
      });
    } catch (e: unknown) {
      if (isAbortError(e)) {
        return err(new TimeoutError(`Request to ${url} timed out after ${timeoutMs}ms`, {
          provider: this.provider,
          meta: { url, timeoutMs },
        }));
      }
      const message = e instanceof Error ? e.message : String(e);
      return err(new NetworkError(`Network error for ${url}: ${message}`, {
        provider: this.provider,
        meta: { url },
        cause: e instanceof Error ? e : undefined,
      }));
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Resolves the request URL, reporting an insecure one as a `Result` rather
   * than throwing out of `send`. `createPaymentClient` already rejects insecure
   * base URLs at construction; this is the last line of defence for URLs built
   * by an adapter.
   */
  private tryBuildUrl(pathOrUrl: string): Result<string, PaymentError> {
    const resolved = pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")
      ? pathOrUrl
      : this.baseUrl
        ? `${this.baseUrl.replace(/\/$/, "")}/${pathOrUrl.replace(/^\//, "")}`
        : pathOrUrl;

    if (resolved.startsWith("http://")) {
      return err(new NetworkError(`HTTP URLs are not allowed: ${resolved}`, {
        provider: this.provider,
        meta: { url: resolved },
      }));
    }

    return ok(resolved);
  }

  private mapError(
    status: number,
    body: string,
    url: string,
    headers: ResponseHeadersLike,
  ): Result<never, PaymentError> {
    const meta: Record<string, unknown> = { url, status, body: body.slice(0, 500) };

    // Retry-After is only meaningful where the provider asked us to come back.
    const retryAfterMs = parseRetryAfterMs(headers.get("retry-after") ?? undefined, Date.now());
    if (retryAfterMs !== undefined && (status === 429 || status >= 500)) {
      meta["retryAfterMs"] = retryAfterMs;
    }

    if (status >= 500) {
      return err(new ProviderUnavailableError(
        `Provider returned ${status} for ${url}`,
        {
          provider: this.provider,
          providerCode: String(status),
          meta,
        },
      ));
    }

    if (status === 429) {
      return err(new ProviderRateLimitError(
        `Rate limited (${status}) by provider`,
        {
          provider: this.provider,
          providerCode: String(status),
          meta,
        },
      ));
    }

    if (status === 400) {
      return err(new ProviderBadRequestError(
        `Bad request (${status}) to provider`,
        {
          provider: this.provider,
          providerCode: String(status),
          meta,
        },
      ));
    }

    if (status === 401 || status === 403) {
      return err(new ProviderUnauthorizedError(
        `Unauthorized (${status}) to provider`,
        {
          provider: this.provider,
          providerCode: String(status),
          httpStatus: status,
          meta,
        },
      ));
    }

    if (status === 404) {
      return err(new ProviderNotFoundError(
        `Not found (${status}) at provider`,
        {
          provider: this.provider,
          providerCode: String(status),
          meta,
        },
      ));
    }

    if (status === 409) {
      return err(new ProviderConflictError(
        `Conflict (${status}) at provider`,
        {
          provider: this.provider,
          providerCode: String(status),
          meta,
        },
      ));
    }

    return err(new ProviderError(
      `Provider returned error ${status}`,
      {
        provider: this.provider,
        providerCode: String(status),
        httpStatus: status,
        isRetryable: false,
        meta,
      },
    ));
  }
}

function isAbortError(e: unknown): boolean {
  if (e instanceof Error && e.name === "AbortError") return true;
  return false;
}

function retryAfterFromError(error: PaymentError | undefined): number | undefined {
  const value = error?.meta?.["retryAfterMs"];
  return typeof value === "number" ? value : undefined;
}

function isRetryableError(error: PaymentError): boolean {
  if (error.isRetryable) return true;
  if (error instanceof ProviderUnavailableError) return true;
  if (error instanceof ProviderRateLimitError) return true;
  if (error instanceof NetworkError) return true;
  if (error instanceof TimeoutError) return true;
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
