import "../infrastructure/providers/paystack/register.js";
import "../infrastructure/providers/bachs/register.js";

import type { PaymentClientConfig } from "../application/client-config.js";
import type { PaymentClient } from "../application/payment-client.js";
import { PaymentService } from "../application/services/payment-service.js";
import { RefundService } from "../application/services/refund-service.js";
import { WebhookService } from "../application/services/webhook-service.js";
import { TransferService } from "../application/services/transfer-service.js";
import { ProductService } from "../application/services/product-service.js";
import { SubscriptionService } from "../application/services/subscription-service.js";
import { CustomerService } from "../application/services/customer-service.js";
import { isSubscriptionProvider } from "../application/ports/subscription-provider.js";
import { ProviderRegistry } from "../application/services/provider-registry.js";
import { EventSubscriptionView } from "../application/services/event-subscription-view.js";
import { createProviderFactory } from "../infrastructure/providers/provider-factory.js";
import { FetchHttpClient } from "../infrastructure/http/fetch-http-client.js";
import { ConsoleLogger } from "../infrastructure/logging/console-logger.js";
import { NoopLogger } from "../infrastructure/logging/noop-logger.js";
import { SystemClock } from "../infrastructure/clock/system-clock.js";
import { UlidIdGenerator } from "../infrastructure/id/ulid-id-generator.js";
import { InMemoryEventBus } from "../infrastructure/event-bus/in-memory-event-bus.js";
import { HmacWebhookVerifier } from "../infrastructure/webhook/hmac-webhook-verifier.js";
import type { Logger } from "../application/ports/logger.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { Provider } from "../domain/provider/provider.js";
import type { HealthStatus } from "../application/ports/payment-provider.js";
import type { ProviderFactory, ProviderConfig } from "../application/ports/provider-factory.js";
import { ConfigurationError } from "../errors/configuration-error.js";

function createLogger(config: PaymentClientConfig): Logger {
  if (config.logger) return config.logger;
  if (config.logging?.level === "debug") {
    return new ConsoleLogger({ provider: "tec-payment" });
  }
  return new NoopLogger();
}

/**
 * `retry` was part of the public config but was never applied: the client
 * always retried idempotent requests once after a fixed delay. Invalid values
 * are rejected here rather than silently ignored.
 */
function resolveRetryConfig(config: PaymentClientConfig): {
  readonly maxRetries: number;
  readonly delayMs: number | undefined;
} {
  const maxRetries = config.retry?.maxRetries;
  const delayMs = config.retry?.delayMs;

  if (maxRetries !== undefined && (!Number.isInteger(maxRetries) || maxRetries < 0)) {
    throw new ConfigurationError(
      `retry.maxRetries must be a non-negative integer, got ${String(maxRetries)}`,
    );
  }
  if (delayMs !== undefined && (!Number.isFinite(delayMs) || delayMs < 0)) {
    throw new ConfigurationError(
      `retry.delayMs must be a non-negative number, got ${String(delayMs)}`,
    );
  }

  return { maxRetries: maxRetries ?? 1, delayMs };
}

/**
 * `http.timeoutMs` and `http.baseUrl` are the client-wide defaults; a
 * provider's own `timeoutMs`/`baseUrl` wins so one provider (a Bachs sandbox,
 * a proxy) can differ from the rest.
 */
function resolveHttpConfig(config: PaymentClientConfig): {
  readonly timeoutMs: number | undefined;
  readonly baseUrl: string | undefined;
} {
  const timeoutMs = config.http?.timeoutMs;
  if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs <= 0)) {
    throw new ConfigurationError(
      `http.timeoutMs must be a positive integer, got ${String(timeoutMs)}`,
    );
  }

  return { timeoutMs, baseUrl: config.http?.baseUrl };
}

/**
 * HTTPS is the default and the only supported production transport. A local
 * stub or a plain-http proxy has to be opted into explicitly per provider, so
 * it can never happen by accident.
 */
function assertSecureBaseUrl(
  providerId: string,
  baseUrl: string | undefined,
  allowInsecure: boolean | undefined,
): void {
  if (!baseUrl || !baseUrl.startsWith("http://")) return;
  if (allowInsecure) return;

  throw new ConfigurationError(
    `Provider "${providerId}" is configured with an insecure base URL (${baseUrl}). Set allowInsecureBaseUrl: true on that provider to use it (tests and local stubs only), or use an https URL.`,
  );
}

export function createPaymentClient(config: PaymentClientConfig): PaymentClient {
  const logger = createLogger(config);

  if (!config.providers || Object.keys(config.providers).length === 0) {
    throw new ConfigurationError("At least one provider must be configured");
  }

  const retry = resolveRetryConfig(config);
  const httpDefaults = resolveHttpConfig(config);

  const clock = config.clock ?? new SystemClock();
  const idGenerator = config.idGenerator ?? new UlidIdGenerator();

  const eventBus: EventBus = config.eventBus ?? new InMemoryEventBus(
    logger.child({ component: "event-bus" }),
  );

  const providerFactory = createProviderFactory();

  const providerMap = new Map<Provider, ReturnType<ProviderFactory["create"]>>();

  for (const [providerId, providerConfig] of Object.entries(config.providers)) {
    if (!providerConfig || providerConfig.enabled === false) continue;

    const baseUrl = providerConfig.baseUrl ?? httpDefaults.baseUrl;
    assertSecureBaseUrl(providerId, baseUrl, providerConfig.allowInsecureBaseUrl);

    const httpClient = config.httpClient ?? new FetchHttpClient({
      baseUrl,
      defaultTimeoutMs: providerConfig.timeoutMs ?? httpDefaults.timeoutMs,
      maxRetries: retry.maxRetries,
      retryBaseDelayMs: retry.delayMs,
      provider: providerId as Provider,
      logger: logger.child({ provider: providerId }),
    });

    const webhookSecret = (providerConfig.webhookSecret ?? providerConfig.secretKey) as string;
    const webhookVerifier = new HmacWebhookVerifier(webhookSecret, "sha512");

    const provider = providerFactory.create(providerId as Provider, providerConfig, {
      httpClient,
      logger: logger.child({ provider: providerId }),
      clock,
      idGenerator,
      eventBus,
      webhookVerifier,
    });

    providerMap.set(providerId as Provider, provider);
  }

  if (providerMap.size === 0) {
    throw new ConfigurationError("No providers are enabled. Check your configuration.");
  }

  const defaultProviderId = config.defaultProvider
    ? (config.defaultProvider as Provider)
    : (providerMap.keys().next().value as Provider);

  if (!providerMap.has(defaultProviderId)) {
    throw new ConfigurationError(
      `Default provider "${config.defaultProvider}" is not configured or enabled.`,
    );
  }

  const defaultProvider = providerMap.get(defaultProviderId)!;

  const providers = new ProviderRegistry(providerFactory, providerMap, logger);

  const payments = new PaymentService(
    defaultProvider,
    eventBus,
    logger.child({ component: "payment-service" }),
    clock,
    idGenerator,
  );

  const serviceDeps = {
    eventBus,
    logger,
    clock,
    idGenerator,
  };

  const refunds = new RefundService(defaultProvider, serviceDeps);
  const webhooks = new WebhookService(providerMap, serviceDeps);

  const transferDeps = {
    eventBus,
    logger: logger.child({ component: "transfer-service" }),
    clock,
    idGenerator,
  };
  const transfers = new TransferService(defaultProvider, transferDeps.eventBus, transferDeps.logger, transferDeps.clock, transferDeps.idGenerator);

  // Catalog and billing exist on providers that implement the subscription
  // capability; the facades report an UnsupportedProviderError otherwise.
  const subscriptionProvider = isSubscriptionProvider(defaultProvider) ? defaultProvider : undefined;
  const catalogDeps = {
    providerId: defaultProviderId,
    subscriptionProvider,
    logger: logger.child({ component: "product-service" }),
  };
  const products = new ProductService(catalogDeps);
  const subscriptions = new SubscriptionService({
    ...catalogDeps,
    logger: logger.child({ component: "subscription-service" }),
    eventBus,
    clock,
    idGenerator,
  });
  const customers = new CustomerService({
    ...catalogDeps,
    logger: logger.child({ component: "customer-service" }),
  });

  const events = new EventSubscriptionView(eventBus);

  return {
    payments,
    refunds,
    webhooks,
    transfers,
    products,
    subscriptions,
    customers,
    events,
    providers,
    async health(): Promise<ReadonlyArray<HealthStatus>> {
      const results: HealthStatus[] = [];
      for (const [_id, provider] of providerMap) {
        try {
          results.push(await provider.health());
        } catch {
          results.push({
            healthy: false,
            latencyMs: 0,
            timestamp: clock.now(),
          });
        }
      }
      return results;
    },
  };
}

export function createClientFromEnv(): PaymentClient {
  const defaultProvider = process.env.TEC_PAYMENT_DEFAULT_PROVIDER ?? "paystack";
  const logLevel = (process.env.TEC_PAYMENT_LOGGING_LEVEL ?? "info") as "debug" | "info" | "warn" | "error";

  const providers: Record<string, ProviderConfig> = {};

  const paystackKey = process.env.TEC_PAYMENT_PAYSTACK_SECRET_KEY ?? process.env.PAYSTACK_SECRET_KEY;
  if (paystackKey) {
    providers.paystack = {
      secretKey: paystackKey,
      webhookSecret: process.env.TEC_PAYMENT_PAYSTACK_WEBHOOK_SECRET ?? process.env.PAYSTACK_WEBHOOK_SECRET,
      baseUrl: process.env.TEC_PAYMENT_PAYSTACK_BASE_URL ?? process.env.PAYSTACK_BASE_URL,
    };
  }

  const bachsKey = process.env.TEC_PAYMENT_BACHS_SECRET_KEY ?? process.env.BACHS_SECRET_KEY;
  if (bachsKey) {
    providers.bachs = {
      secretKey: bachsKey,
      // Bachs signs webhooks with the endpoint signing secret (whsec_...),
      // never with the API key, so there is no fallback here.
      webhookSecret: process.env.TEC_PAYMENT_BACHS_WEBHOOK_SECRET ?? process.env.BACHS_WEBHOOK_SECRET,
      baseUrl: process.env.TEC_PAYMENT_BACHS_BASE_URL ?? process.env.BACHS_BASE_URL,
      timeoutMs: process.env.TEC_PAYMENT_BACHS_TIMEOUT_MS
        ? Number(process.env.TEC_PAYMENT_BACHS_TIMEOUT_MS)
        : undefined,
    };
  }

  return createPaymentClient({
    providers,
    defaultProvider,
    logging: { level: logLevel },
  });
}

/**
 * The standalone implementation is named distinctly from the property so the
 * generated `.d.ts` emits `var fromEnv: typeof createClientFromEnv` instead of
 * a self-referential `typeof fromEnv` (which is invalid TypeScript for
 * consumers using `skipLibCheck: false`).
 */
createPaymentClient.fromEnv = createClientFromEnv;
