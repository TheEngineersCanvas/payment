import type { PaymentService } from "./services/payment-service.js";
import type { RefundService } from "./services/refund-service.js";
import type { WebhookService } from "./services/webhook-service.js";
import type { TransferService } from "./services/transfer-service.js";
import type { ProductService } from "./services/product-service.js";
import type { SubscriptionService } from "./services/subscription-service.js";
import type { CustomerService } from "./services/customer-service.js";
import type { ProviderRegistry } from "./services/provider-registry.js";
import type { EventSubscriptionView } from "./services/event-subscription-view.js";
import type { HealthStatus } from "./ports/payment-provider.js";

export interface PaymentClient {
  readonly payments: PaymentService;
  readonly refunds: RefundService;
  readonly webhooks: WebhookService;
  readonly transfers: TransferService;
  /**
   * Catalog, recurring billing, and billing customers. Available on providers
   * that implement the subscription capability (Bachs); every method returns
   * an `UnsupportedProviderError` otherwise.
   */
  readonly products: ProductService;
  readonly subscriptions: SubscriptionService;
  readonly customers: CustomerService;
  readonly events: EventSubscriptionView;
  readonly providers: ProviderRegistry;
  health(): Promise<ReadonlyArray<HealthStatus>>;
}
