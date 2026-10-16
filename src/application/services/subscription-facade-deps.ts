import type { Provider } from "../../domain/provider/provider.js";
import type { Logger } from "../ports/logger.js";
import type { EventBus } from "../ports/event-bus.js";
import type { Clock } from "../ports/clock.js";
import type { IdGenerator } from "../ports/id-generator.js";
import type { SubscriptionProvider } from "../ports/subscription-provider.js";
import { UnsupportedProviderError } from "../../errors/unsupported-provider-error.js";

/**
 * Shared dependencies for the catalog/billing facades.
 *
 * `subscriptionProvider` is undefined when the configured provider does not
 * implement the subscription capability; every facade method then returns an
 * `UnsupportedProviderError` instead of throwing, so an application can call
 * the API unconditionally and handle one error shape.
 */
export interface SubscriptionFacadeDeps {
  readonly providerId: Provider;
  readonly subscriptionProvider?: SubscriptionProvider;
  readonly logger: Logger;
  readonly eventBus?: EventBus;
  readonly clock?: Clock;
  readonly idGenerator?: IdGenerator;
}

export function unsupportedProviderError(
  providerId: Provider,
  feature: string,
): UnsupportedProviderError {
  return new UnsupportedProviderError(
    `Provider "${providerId}" does not support ${feature}. Configure a provider that implements the subscription capability (Bachs does).`,
    { provider: providerId },
  );
}
