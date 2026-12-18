export { VERSION } from "./version.js";

export { Currency } from "../domain/money/currency.js";
export { Money, MinorUnits } from "../domain/money/money.js";
export { PaymentReference } from "../domain/reference/payment-reference.js";
export { Provider } from "../domain/provider/provider.js";
export type { Metadata } from "../domain/metadata/metadata.js";

export type { Result } from "../shared/result/result.js";
export { ok, err, attempt } from "../shared/result/result.js";

export type { PaymentErrorOptions } from "../errors/payment-error.js";
export { PaymentError } from "../errors/payment-error.js";
export { ConfigurationError } from "../errors/configuration-error.js";
export { ValidationError } from "../errors/validation-error.js";
export {
  ProviderError,
  ProviderBadRequestError,
  ProviderUnauthorizedError,
  ProviderNotFoundError,
  ProviderConflictError,
  ProviderRateLimitError,
} from "../errors/provider-error.js";
export { ProviderUnavailableError } from "../errors/provider-unavailable-error.js";
export { UnsupportedProviderError } from "../errors/unsupported-provider-error.js";
export { NetworkError } from "../errors/network-error.js";
export { TimeoutError } from "../errors/timeout-error.js";
export { WebhookValidationError } from "../errors/webhook-validation-error.js";
export { VerificationError } from "../errors/verification-error.js";
export { RefundError } from "../errors/refund-error.js";
export { InternalError } from "../errors/internal-error.js";

export { ErrorCode, ErrorCategory } from "../errors/error-codes.js";

export { createPaymentClient } from "./client.js";
export type { PaymentClient } from "../application/payment-client.js";
export type { PaymentClientConfig } from "../application/client-config.js";
export type { Logger } from "../application/ports/logger.js";
export type { EventBus, EventSubscription, EventHandler, Unsubscribe } from "../application/ports/event-bus.js";

export type { Clock } from "../application/ports/clock.js";
export type { IdGenerator } from "../application/ports/id-generator.js";
export type { HttpClient, HttpRequest, HttpResponse } from "../application/ports/http-client.js";

export type {
  ProviderCapabilities,
  ListQuery,
  Page,
  HealthStatus,
  RefundRequest,
  RefundResult,
} from "../application/ports/payment-provider.js";

export type { Payment } from "../domain/payment/payment.js";
export type { PaymentStatus, PaymentStatusKind } from "../domain/payment/payment-status.js";
export { isFinalStatus, isTransitionAllowed } from "../domain/payment/payment-status.js";
export type { PaymentRequest, PaymentRequestItem, CustomerReference } from "../domain/payment/payment-request.js";
export type { PaymentChannel } from "../domain/payment/payment-channel.js";
export type { PaymentAttempt } from "../domain/payment/payment-attempt.js";
export type { Customer } from "../domain/customer/customer.js";
export type { PortalSession } from "../domain/customer/portal-session.js";

export type { Product, ProductStatus } from "../domain/product/product.js";
export { isRecurring } from "../domain/product/product.js";
export type { ProductPrice, PriceType, CurrencyPriceOption } from "../domain/product/product-price.js";
export { RecurringCadence } from "../domain/product/recurring-cadence.js";
export type { RecurringInterval } from "../domain/product/recurring-cadence.js";

export type { Subscription } from "../domain/subscription/subscription.js";
export type { SubscriptionStatus, SubscriptionStatusKind } from "../domain/subscription/subscription-status.js";
export {
  isFinalSubscriptionStatus,
  isSubscriptionActive,
  isSubscriptionDelinquent,
} from "../domain/subscription/subscription-status.js";

export type { ProductService } from "../application/services/product-service.js";
export type { SubscriptionService } from "../application/services/subscription-service.js";
export type { CustomerService } from "../application/services/customer-service.js";
export type {
  SubscriptionProvider,
  CreateProductInput,
  UpdateProductInput,
  ProductListQuery,
  ProductPriceInput,
  CurrencyPriceInput,
  SubscriptionListQuery,
  UpdateSubscriptionInput,
  CancelSubscriptionInput,
  CreateCustomerInput,
  UpdateCustomerInput,
  CustomerListQuery,
} from "../application/ports/subscription-provider.js";
export { isSubscriptionProvider } from "../application/ports/subscription-provider.js";
export type { ProviderInstance } from "../application/ports/provider-factory.js";

export type { Refund } from "../domain/refund/refund.js";
export type { RefundWebhook } from "../domain/refund/refund-webhook.js";
export type { RefundStatus, RefundStatusKind } from "../domain/refund/refund-status.js";
export { isFinalRefundStatus } from "../domain/refund/refund-status.js";
export { RefundReason } from "../domain/refund/refund-reason.js";

export type { Dispute } from "../domain/dispute/dispute.js";
export type { DisputeStatus, DisputeStatusKind } from "../domain/dispute/dispute-status.js";
export { isFinalDisputeStatus } from "../domain/dispute/dispute-status.js";

export type { WebhookEvent } from "../domain/webhook/webhook-event.js";

export type {
  PaymentEvent,
  PaymentEventType,
  PaymentInitialized,
  PaymentPending,
  PaymentSucceeded,
  PaymentFailed,
  VerificationCompleted,
  WebhookReceived,
  RefundInitiated,
  RefundSucceeded,
  RefundFailed,
  TransferInitiated,
  TransferSucceeded,
  TransferFailed,
  TransferReversed,
  SubscriptionUpdated,
  SubscriptionCanceled,
} from "../domain/events/payment-events.js";

export type { WebhookInput } from "../application/services/webhook-service.js";
export type { RefundCreateInput } from "../application/services/refund-service.js";

export type { Transfer } from "../domain/transfer/transfer.js";
export type { TransferStatus, TransferStatusKind } from "../domain/transfer/transfer-status.js";
export { isFinalTransferStatus } from "../domain/transfer/transfer-status.js";
export type { TransferRecipient } from "../domain/transfer/transfer-recipient.js";
export type { BankCode } from "../domain/transfer/bank-code.js";
export type { ResolveAccountResult, CreateRecipientInput, InitiateTransferInput } from "../application/ports/payment-provider.js";

export { createMockClient, MockHttpClient } from "./mock.js";
export type { MockResponse, MockClientOptions } from "./mock.js";
