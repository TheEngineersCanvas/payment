import type { Provider } from "../../domain/provider/provider.js";
import type { Logger } from "../ports/logger.js";
import type { EventBus } from "../ports/event-bus.js";
import type { Clock } from "../ports/clock.js";
import type { IdGenerator } from "../ports/id-generator.js";
import type { Page } from "../ports/payment-provider.js";
import type {
  CancelSubscriptionInput,
  SubscriptionListQuery,
  SubscriptionProvider,
  UpdateSubscriptionInput,
} from "../ports/subscription-provider.js";
import type { Subscription } from "../../domain/subscription/subscription.js";
import type { PaymentError } from "../../errors/payment-error.js";
import { ValidationError } from "../../errors/validation-error.js";
import { err, type Result } from "../../shared/result/result.js";
import { unsupportedProviderError, type SubscriptionFacadeDeps } from "./subscription-facade-deps.js";

/**
 * Recurring billing facade.
 *
 * Subscriptions are created by completing a checkout for a recurring product —
 * there is no create-subscription call — so this facade lists, inspects,
 * changes plan, moves trials, and cancels.
 */
export class SubscriptionService {
  private readonly providerId: Provider;
  private readonly subscriptions: SubscriptionProvider | undefined;
  private readonly logger: Logger;
  private readonly eventBus: EventBus | undefined;
  private readonly clock: Clock | undefined;
  private readonly idGenerator: IdGenerator | undefined;

  constructor(deps: SubscriptionFacadeDeps) {
    this.providerId = deps.providerId;
    this.subscriptions = deps.subscriptionProvider;
    this.logger = deps.logger;
    this.eventBus = deps.eventBus;
    this.clock = deps.clock;
    this.idGenerator = deps.idGenerator;
  }

  async list(query: SubscriptionListQuery = {}): Promise<Result<Page<Subscription>, PaymentError>> {
    if (!this.subscriptions) return err(unsupportedProviderError(this.providerId, "subscriptions"));
    this.logger.info("listing subscriptions", { provider: this.providerId, ...query });
    return this.subscriptions.listSubscriptions(query);
  }

  async fetch(id: string): Promise<Result<Subscription, PaymentError>> {
    if (!this.subscriptions) return err(unsupportedProviderError(this.providerId, "subscriptions"));
    this.logger.info("fetching subscription", { provider: this.providerId, subscriptionId: id });
    return this.subscriptions.fetchSubscription(id);
  }

  /**
   * Applies exactly one change. Bachs rejects combined intents, so combining
   * `productId`, `trialEnd`, `paymentMethodId`, or `metadata` in one call
   * throws rather than sending a request the provider will refuse.
   *
   * Emits `subscription.updated` on success.
   */
  async update(id: string, input: UpdateSubscriptionInput): Promise<Result<Subscription, PaymentError>> {
    if (!this.subscriptions) return err(unsupportedProviderError(this.providerId, "subscriptions"));

    const intents = [
      input.productId !== undefined,
      input.trialEnd !== undefined,
      input.paymentMethodId !== undefined,
      input.metadata !== undefined,
    ].filter(Boolean).length;

    if (intents === 0) {
      throw new ValidationError(
        "Subscription update requires exactly one intent: productId, trialEnd, paymentMethodId, or metadata",
      );
    }
    if (intents > 1) {
      throw new ValidationError(
        "Bachs accepts exactly one subscription intent per call; send productId, trialEnd, paymentMethodId, and metadata in separate calls",
      );
    }

    this.logger.info("updating subscription", { provider: this.providerId, subscriptionId: id });
    const result = await this.subscriptions.updateSubscription(id, input);
    if (result.ok) this.emit("subscription.updated", result.value);
    return result;
  }

  /**
   * Cancels immediately, or at the period end when `atPeriodEnd` is true.
   * Emits `subscription.canceled` on success.
   */
  async cancel(id: string, input: CancelSubscriptionInput = {}): Promise<Result<Subscription, PaymentError>> {
    if (!this.subscriptions) return err(unsupportedProviderError(this.providerId, "subscriptions"));
    this.logger.info("canceling subscription", {
      provider: this.providerId,
      subscriptionId: id,
      atPeriodEnd: input.atPeriodEnd ?? false,
    });
    const result = await this.subscriptions.cancelSubscription(id, input);
    if (result.ok) this.emit("subscription.canceled", result.value);
    return result;
  }

  private emit(type: "subscription.updated" | "subscription.canceled", subscription: Subscription): void {
    if (!this.eventBus) return;
    const occurredAt = this.clock?.now() ?? new Date();
    const correlationId = this.idGenerator?.generate() ?? "unknown";
    if (type === "subscription.updated") {
      this.eventBus.emit({ type: "subscription.updated", subscription, occurredAt, correlationId });
    } else {
      this.eventBus.emit({ type: "subscription.canceled", subscription, occurredAt, correlationId });
    }
  }
}
