import type { Currency } from "../../../domain/money/currency.js";
import type { Customer } from "../../../domain/customer/customer.js";
import type { PortalSession } from "../../../domain/customer/portal-session.js";
import type { Product, ProductStatus } from "../../../domain/product/product.js";
import { RecurringCadence } from "../../../domain/product/recurring-cadence.js";
import type { ProductPrice } from "../../../domain/product/product-price.js";
import type { Subscription } from "../../../domain/subscription/subscription.js";
import type { SubscriptionStatus } from "../../../domain/subscription/subscription-status.js";
import { Provider } from "../../../domain/provider/provider.js";
import type { Page } from "../../../application/ports/payment-provider.js";
import type {
  CancelSubscriptionInput,
  CreateCustomerInput,
  CreateProductInput,
  ProductPriceInput,
  UpdateCustomerInput,
  UpdateProductInput,
  UpdateSubscriptionInput,
} from "../../../application/ports/subscription-provider.js";
import type {
  BachsCancelSubscriptionRequest,
  BachsCreateCustomerRequest,
  BachsCreateProductRequest,
  BachsCurrencyOptionInput,
  BachsCurrencyOptionResponse,
  BachsCustomerListItemResponse,
  BachsCustomerListResponse,
  BachsCustomerResponse,
  BachsPortalSessionResponse,
  BachsPriceInput,
  BachsPriceResponse,
  BachsProductListResponse,
  BachsProductResponse,
  BachsSubscriptionCustomer,
  BachsSubscriptionListResponse,
  BachsSubscriptionResponse,
  BachsUpdateCustomerRequest,
  BachsUpdateProductRequest,
  BachsUpdateSubscriptionRequest,
} from "./bachs-types.js";
import { fromBachsAmount, toBachsAmount } from "./bachs-money.js";
import { mapBachsMetadata, toBachsDate } from "./bachs-primitives.js";

const BACHS: Provider = Provider("bachs");

/** Timestamps Bachs omits on some payloads resolve to the epoch rather than throwing. */
const EPOCH = new Date(0);

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

function mapBachsPrice(price: BachsPriceResponse): ProductPrice {
  const currency = price.currency as Currency;
  return {
    priceType: price.price_type ?? "fixed",
    currency,
    amount: price.amount ? fromBachsAmount(price.amount, currency) : undefined,
    presetAmount: price.preset_amount ? fromBachsAmount(price.preset_amount, currency) : undefined,
    minimumAmount: price.minimum_amount ? fromBachsAmount(price.minimum_amount, currency) : undefined,
    maximumAmount: price.maximum_amount ? fromBachsAmount(price.maximum_amount, currency) : undefined,
    currencyOptions: (price.currency_options ?? []).map(mapBachsCurrencyOption),
  };
}

function mapBachsCurrencyOption(option: BachsCurrencyOptionResponse) {
  const currency = option.currency as Currency;
  return {
    currency,
    amount: option.amount ? fromBachsAmount(option.amount, currency) : undefined,
    minimumAmount: option.minimum_amount ? fromBachsAmount(option.minimum_amount, currency) : undefined,
    maximumAmount: option.maximum_amount ? fromBachsAmount(option.maximum_amount, currency) : undefined,
  };
}

export function mapBachsProduct(product: BachsProductResponse): Product {
  return {
    id: product.id,
    providerId: BACHS,
    name: product.name,
    description: product.description ?? undefined,
    price: mapBachsPrice(product.price),
    // An unrecognised status must never look sellable, so it maps to archived.
    status: (product.status === "archived" ? "archived" : product.status === "active" ? "active" : "archived") as ProductStatus,
    billingCycle: product.billing_cycle ? RecurringCadence(product.billing_cycle) : undefined,
    trialPeriod: product.trial_period ? RecurringCadence(product.trial_period) : undefined,
    metadata: mapBachsMetadata(product.metadata),
    createdAt: toBachsDate(product.created_at) ?? EPOCH,
    updatedAt: toBachsDate(product.updated_at) ?? toBachsDate(product.created_at) ?? EPOCH,
    archivedAt: toBachsDate(product.archived_at),
  };
}

export function mapBachsProductListResponse(response: BachsProductListResponse): Page<Product> {
  const pagination = response.pagination;
  const limit = pagination.limit ?? response.items.length;
  const offset = pagination.offset ?? 0;
  return {
    items: response.items.map(mapBachsProduct),
    total: pagination.total ?? response.items.length,
    page: limit > 0 ? Math.floor(offset / limit) + 1 : 1,
    perPage: limit,
    nextCursor: pagination.next_cursor ?? null,
  };
}

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

function mapBachsSubscriptionCustomer(customer: BachsSubscriptionCustomer): Customer {
  return {
    id: customer.customer_id,
    email: customer.email,
    phone: customer.phone_number ?? undefined,
    name: customer.name ?? undefined,
    metadata: mapBachsMetadata(customer.metadata),
  };
}

/**
 * An unrecognised status must never grant access, so it maps to `paused`
 * (not billing, not canceled) rather than `active`.
 */
function mapBachsSubscriptionStatus(
  status: string,
  trialEnd: Date | undefined,
  canceledAt: Date | undefined,
  fallback: Date,
): SubscriptionStatus {
  switch (status) {
    case "trialing":
      return { kind: "trialing", trialEnd: trialEnd ?? fallback };
    case "active":
      return { kind: "active" };
    case "past_due":
      return { kind: "pastDue" };
    case "unpaid":
      return { kind: "unpaid" };
    case "canceled":
      return { kind: "canceled", canceledAt: canceledAt ?? fallback };
    case "paused":
      return { kind: "paused" };
    default:
      return { kind: "paused" };
  }
}

export function mapBachsSubscription(subscription: BachsSubscriptionResponse): Subscription {
  const createdAt = toBachsDate(subscription.created_at) ?? EPOCH;
  const trialEnd = toBachsDate(subscription.trial_end);
  const canceledAt = toBachsDate(subscription.canceled_at);
  const periodStart = toBachsDate(subscription.current_period_start) ?? createdAt;

  return {
    id: subscription.id,
    providerId: BACHS,
    customer: mapBachsSubscriptionCustomer(subscription.customer),
    productId: subscription.product?.id,
    productName: subscription.product?.name,
    status: mapBachsSubscriptionStatus(subscription.status, trialEnd, canceledAt, createdAt),
    amount: fromBachsAmount(subscription.amount, subscription.currency as Currency),
    billingCycle: RecurringCadence(subscription.billing_cycle),
    quantity: subscription.quantity ?? 1,
    currentPeriodStart: periodStart,
    currentPeriodEnd: toBachsDate(subscription.current_period_end) ?? periodStart,
    nextBilledAt: toBachsDate(subscription.next_billed_at),
    cancelAtPeriodEnd: subscription.cancel_at_period_end ?? false,
    canceledAt,
    createdAt,
    metadata: mapBachsMetadata(subscription.metadata),
  };
}

export function mapBachsSubscriptionListResponse(
  response: BachsSubscriptionListResponse,
): Page<Subscription> {
  const pagination = response.pagination;
  const limit = pagination.limit ?? response.items.length;
  const offset = pagination.offset ?? 0;
  return {
    items: response.items.map(mapBachsSubscription),
    total: pagination.total ?? response.items.length,
    page: limit > 0 ? Math.floor(offset / limit) + 1 : 1,
    perPage: limit,
    nextCursor: pagination.next_cursor ?? null,
  };
}

// ---------------------------------------------------------------------------
// Customers and portal sessions
// ---------------------------------------------------------------------------

export function mapBachsCustomer(
  customer: BachsCustomerResponse | BachsCustomerListItemResponse,
): Customer {
  return {
    id: customer.customer_id,
    email: customer.email,
    phone: "phone_number" in customer ? customer.phone_number ?? undefined : undefined,
    name: customer.name ?? undefined,
    metadata: mapBachsMetadata(customer.metadata),
  };
}

export function mapBachsCustomerListResponse(response: BachsCustomerListResponse): Page<Customer> {
  const pagination = response.pagination;
  const limit = pagination.limit ?? response.items.length;
  const offset = pagination.offset ?? 0;
  return {
    items: response.items.map(mapBachsCustomer),
    total: pagination.total ?? response.items.length,
    page: limit > 0 ? Math.floor(offset / limit) + 1 : 1,
    perPage: limit,
    nextCursor: pagination.next_cursor ?? null,
  };
}

export function mapBachsPortalSession(session: BachsPortalSessionResponse): PortalSession {
  return { id: session.id, url: session.url };
}

// ---------------------------------------------------------------------------
// Request builders
// ---------------------------------------------------------------------------

function buildCurrencyOptionInput(
  option: NonNullable<ProductPriceInput["currencyOptions"]>[number],
): BachsCurrencyOptionInput {
  return {
    currency: option.currency,
    amount: option.amount ? toBachsAmount(option.amount) : undefined,
    minimum_amount: option.minimumAmount ? toBachsAmount(option.minimumAmount) : undefined,
    maximum_amount: option.maximumAmount ? toBachsAmount(option.maximumAmount) : undefined,
  };
}

function buildPriceInput(price: ProductPriceInput): BachsPriceInput {
  return {
    currency: price.currency,
    price_type: price.priceType,
    amount: price.amount ? toBachsAmount(price.amount) : undefined,
    preset_amount: price.presetAmount ? toBachsAmount(price.presetAmount) : undefined,
    minimum_amount: price.minimumAmount ? toBachsAmount(price.minimumAmount) : undefined,
    maximum_amount: price.maximumAmount ? toBachsAmount(price.maximumAmount) : undefined,
    currency_options: price.currencyOptions?.map(buildCurrencyOptionInput),
  };
}

export function buildBachsCreateProduct(input: CreateProductInput): BachsCreateProductRequest {
  return {
    name: input.name,
    description: input.description,
    price: buildPriceInput(input.price),
    billing_cycle: input.billingCycle,
    trial_period: input.trialPeriod,
    metadata: input.metadata ? { ...input.metadata } : undefined,
  };
}

export function buildBachsUpdateProduct(input: UpdateProductInput): BachsUpdateProductRequest {
  const price =
    input.amount !== undefined || input.currencyOptions !== undefined
      ? {
          amount: input.amount ? toBachsAmount(input.amount) : undefined,
          currency_options: input.currencyOptions?.map(buildCurrencyOptionInput),
        }
      : undefined;

  return {
    name: input.name,
    description: input.description,
    price,
    trial_period: input.trialPeriod,
    metadata: input.metadata ? { ...input.metadata } : undefined,
  };
}

export function buildBachsUpdateSubscription(
  input: UpdateSubscriptionInput,
): BachsUpdateSubscriptionRequest {
  return {
    product_id: input.productId,
    trial_end: input.trialEnd?.toISOString(),
    payment_method_id: input.paymentMethodId,
    metadata: input.metadata ? { ...input.metadata } : undefined,
    proration_behavior: input.prorationBehavior,
  };
}

export function buildBachsCancelSubscription(
  input: CancelSubscriptionInput,
): BachsCancelSubscriptionRequest | undefined {
  if (input.atPeriodEnd === undefined && input.reason === undefined) return undefined;
  return { cancel_at_period_end: input.atPeriodEnd, reason: input.reason };
}

export function buildBachsCreateCustomer(input: CreateCustomerInput): BachsCreateCustomerRequest {
  return {
    email: input.email,
    name: input.name,
    phone_number: input.phone,
    metadata: input.metadata ? { ...input.metadata } : undefined,
  };
}

export function buildBachsUpdateCustomer(input: UpdateCustomerInput): BachsUpdateCustomerRequest {
  return {
    email: input.email,
    name: input.name,
    phone_number: input.phone,
    metadata: input.metadata ? { ...input.metadata } : undefined,
  };
}
