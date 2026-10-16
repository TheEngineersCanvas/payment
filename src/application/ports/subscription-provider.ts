import type { Currency } from "../../domain/money/currency.js";
import type { Money } from "../../domain/money/money.js";
import type { Metadata } from "../../domain/metadata/metadata.js";
import type { Customer } from "../../domain/customer/customer.js";
import type { PortalSession } from "../../domain/customer/portal-session.js";
import type { Product } from "../../domain/product/product.js";
import type { PriceType } from "../../domain/product/product-price.js";
import type { RecurringCadence } from "../../domain/product/recurring-cadence.js";
import type { Subscription } from "../../domain/subscription/subscription.js";
import type { SubscriptionStatusKind } from "../../domain/subscription/subscription-status.js";
import type { Result } from "../../shared/result/result.js";
import type { PaymentError } from "../../errors/payment-error.js";
import type { Page } from "./payment-provider.js";

/**
 * Catalog, subscription, and customer capabilities.
 *
 * Separate from `PaymentProvider` on purpose: a provider that only collects
 * one-time payments stays a valid `PaymentProvider`. Use
 * `isSubscriptionProvider` to detect support at runtime; the SDK's
 * `products`, `subscriptions`, and `customers` facades return
 * `UnsupportedProviderError` when the configured provider does not implement
 * this port.
 */
export interface SubscriptionProvider {
  listProducts(query: ProductListQuery): Promise<Result<Page<Product>, PaymentError>>;
  fetchProduct(id: string): Promise<Result<Product, PaymentError>>;
  createProduct(input: CreateProductInput): Promise<Result<Product, PaymentError>>;
  updateProduct(id: string, input: UpdateProductInput): Promise<Result<Product, PaymentError>>;
  archiveProduct(id: string): Promise<Result<Product, PaymentError>>;
  unarchiveProduct(id: string): Promise<Result<Product, PaymentError>>;

  listSubscriptions(query: SubscriptionListQuery): Promise<Result<Page<Subscription>, PaymentError>>;
  fetchSubscription(id: string): Promise<Result<Subscription, PaymentError>>;
  updateSubscription(id: string, input: UpdateSubscriptionInput): Promise<Result<Subscription, PaymentError>>;
  cancelSubscription(id: string, input: CancelSubscriptionInput): Promise<Result<Subscription, PaymentError>>;

  listCustomers(query: CustomerListQuery): Promise<Result<Page<Customer>, PaymentError>>;
  fetchCustomer(id: string): Promise<Result<Customer, PaymentError>>;
  createCustomer(input: CreateCustomerInput): Promise<Result<Customer, PaymentError>>;
  updateCustomer(id: string, input: UpdateCustomerInput): Promise<Result<Customer, PaymentError>>;

  createPortalSession(customerId: string): Promise<Result<PortalSession, PaymentError>>;
}

export function isSubscriptionProvider(value: unknown): value is SubscriptionProvider {
  const candidate = value as SubscriptionProvider | undefined;
  return (
    typeof candidate?.listSubscriptions === "function" &&
    typeof candidate.createProduct === "function"
  );
}

export interface CurrencyPriceInput {
  readonly currency: Currency;
  readonly amount?: Money;
  readonly minimumAmount?: Money;
  readonly maximumAmount?: Money;
}

export interface ProductPriceInput {
  readonly priceType: PriceType;
  readonly currency: Currency;
  readonly amount?: Money;
  readonly presetAmount?: Money;
  readonly minimumAmount?: Money;
  readonly maximumAmount?: Money;
  /** Replaces the whole set on update; omitted currencies are removed. */
  readonly currencyOptions?: ReadonlyArray<CurrencyPriceInput>;
}

export interface CreateProductInput {
  readonly name: string;
  readonly description?: string;
  readonly price: ProductPriceInput;
  /** Presence makes the product recurring. Immutable once created. */
  readonly billingCycle?: RecurringCadence;
  /** Free period before the first charge; requires a billing cycle. */
  readonly trialPeriod?: RecurringCadence;
  readonly metadata?: Metadata;
}

/**
 * Catalog updates. `billingCycle` is intentionally absent: Bachs treats a
 * product's cadence as immutable, so a different cadence is a new product
 * rather than an update.
 */
export interface UpdateProductInput {
  readonly name?: string;
  readonly description?: string;
  readonly amount?: Money;
  readonly currencyOptions?: ReadonlyArray<CurrencyPriceInput>;
  readonly trialPeriod?: RecurringCadence;
  readonly metadata?: Metadata;
}

export interface ProductListQuery {
  /** Products page by cursor (`Page.nextCursor`); `page` is not supported. */
  readonly cursor?: string;
  readonly limit?: number;
  readonly includeArchived?: boolean;
}

export interface SubscriptionListQuery {
  readonly page?: number;
  readonly limit?: number;
  readonly customerId?: string;
  readonly status?: SubscriptionStatusKind;
}

/**
 * Subscription changes. Every transition Bachs supports is exactly one
 * intent per call — combining them is rejected by the provider, so the
 * service validates that too.
 */
export interface UpdateSubscriptionInput {
  /** Plan change; the replacement must bill on the same interval. */
  readonly productId?: string;
  /** Future date adds or extends a trial; past or now ends it and bills immediately. */
  readonly trialEnd?: Date;
  readonly paymentMethodId?: string;
  readonly metadata?: Metadata;
  /** Only meaningful with `productId`. Defaults to `invoice_now` at Bachs. */
  readonly prorationBehavior?: "invoice_now" | "next_cycle" | "none";
}

export interface CancelSubscriptionInput {
  /** `true` keeps access until the period ends; `false` cancels immediately. */
  readonly atPeriodEnd?: boolean;
  readonly reason?: string;
}

export interface CreateCustomerInput {
  readonly email: string;
  readonly name?: string;
  readonly phone?: string;
  readonly metadata?: Metadata;
}

export interface UpdateCustomerInput {
  readonly email?: string;
  readonly name?: string;
  readonly phone?: string;
  readonly metadata?: Metadata;
}

export interface CustomerListQuery {
  readonly page?: number;
  readonly limit?: number;
  /** Free-text search on customer email or name. */
  readonly search?: string;
}
