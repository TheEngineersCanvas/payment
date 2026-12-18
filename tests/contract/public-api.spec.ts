import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  VERSION,
  createPaymentClient,
  Money,
  MinorUnits,
  Currency,
  PaymentReference,
  Provider,
  ok,
  err,
  attempt,
  PaymentError,
  ConfigurationError,
  ValidationError,
  ProviderError,
  ProviderBadRequestError,
  ProviderUnauthorizedError,
  ProviderNotFoundError,
  ProviderConflictError,
  ProviderRateLimitError,
  ProviderUnavailableError,
  NetworkError,
  TimeoutError,
  WebhookValidationError,
  VerificationError,
  RefundError,
  InternalError,
  ErrorCode,
  ErrorCategory,
  isFinalStatus,
  isTransitionAllowed,
  isFinalRefundStatus,
  isFinalDisputeStatus,
  RefundReason,
  type Metadata,
  type Result,
  type PaymentErrorOptions,
  type PaymentClient,
  type PaymentClientConfig,
  type Logger,
  type EventBus,
  type EventSubscription,
  type EventHandler,
  type Unsubscribe,
  type Clock,
  type IdGenerator,
  type HttpClient,
  type HttpRequest,
  type HttpResponse,
  type ProviderCapabilities,
  type ListQuery,
  type Page,
  type HealthStatus,
  type RefundRequest,
  type RefundResult,
  type Payment,
  type PaymentStatus,
  type PaymentStatusKind,
  type PaymentRequest,
  type CustomerReference,
  type PaymentRequestItem,
  type PaymentChannel,
  type PaymentAttempt,
  type Customer,
  type Refund,
  type RefundWebhook,
  type RefundStatus,
  type RefundStatusKind,
  type Dispute,
  type DisputeStatus,
  type DisputeStatusKind,
  type WebhookEvent,
  type PaymentEvent,
  type PaymentEventType,
  type PaymentInitialized,
  type PaymentPending,
  type PaymentSucceeded,
  type PaymentFailed,
  type VerificationCompleted,
  type WebhookReceived,
  type RefundInitiated,
  type RefundSucceeded,
  type RefundFailed,
  type WebhookInput,
  type RefundCreateInput,
  type Transfer,
  type TransferStatus,
  type TransferStatusKind,
  type TransferRecipient,
  type BankCode,
  type ResolveAccountResult,
  type CreateRecipientInput,
  type InitiateTransferInput,
  isFinalTransferStatus,
  type TransferInitiated,
  type TransferSucceeded,
  type TransferFailed,
  type TransferReversed,
  type Product,
  type ProductStatus,
  type ProductPrice,
  type PriceType,
  type CurrencyPriceOption,
  RecurringCadence,
  type RecurringInterval,
  isRecurring,
  type Subscription,
  type SubscriptionStatus,
  type SubscriptionStatusKind,
  isFinalSubscriptionStatus,
  isSubscriptionActive,
  isSubscriptionDelinquent,
  type PortalSession,
  type ProductService,
  type SubscriptionService,
  type CustomerService,
  type SubscriptionProvider,
  type ProviderInstance,
  isSubscriptionProvider,
  type CreateProductInput,
  type UpdateProductInput,
  type ProductListQuery,
  type ProductPriceInput,
  type CurrencyPriceInput,
  type SubscriptionListQuery,
  type UpdateSubscriptionInput,
  type CancelSubscriptionInput,
  type CreateCustomerInput,
  type UpdateCustomerInput,
  type CustomerListQuery,
  type SubscriptionUpdated,
  type SubscriptionCanceled,
  UnsupportedProviderError,
  createMockClient,
  MockHttpClient,
  type MockResponse,
  type MockClientOptions,
} from "../../src/public-api/index.js";

describe("public-api barrel exports", () => {
  it("exports all documented value exports", () => {
    // Read from package.json so a release bump does not have to edit this test.
    const packageJson = JSON.parse(
      readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../package.json"), "utf-8"),
    ) as { version: string };
    expect(VERSION).toBe(packageJson.version);
    expect(typeof createPaymentClient).toBe("function");
    expect(typeof Money).toBe("function");
    expect(typeof MinorUnits).toBe("function");
    expect(typeof Currency).toBe("function");
    expect(typeof PaymentReference).toBe("function");
    expect(typeof Provider).toBe("function");
    expect(typeof ok).toBe("function");
    expect(typeof err).toBe("function");
    expect(typeof attempt).toBe("function");
    expect(typeof PaymentError).toBe("function");
    expect(typeof ConfigurationError).toBe("function");
    expect(typeof ValidationError).toBe("function");
    expect(typeof ProviderError).toBe("function");
    expect(typeof ProviderBadRequestError).toBe("function");
    expect(typeof ProviderUnauthorizedError).toBe("function");
    expect(typeof ProviderNotFoundError).toBe("function");
    expect(typeof ProviderConflictError).toBe("function");
    expect(typeof ProviderRateLimitError).toBe("function");
    expect(typeof ProviderUnavailableError).toBe("function");
    expect(typeof NetworkError).toBe("function");
    expect(typeof TimeoutError).toBe("function");
    expect(typeof WebhookValidationError).toBe("function");
    expect(typeof VerificationError).toBe("function");
    expect(typeof RefundError).toBe("function");
    expect(typeof InternalError).toBe("function");
    expect(ErrorCode).toBeDefined();
    expect(ErrorCategory).toBeDefined();
    expect(typeof isFinalStatus).toBe("function");
    expect(typeof isTransitionAllowed).toBe("function");
    expect(typeof isFinalRefundStatus).toBe("function");
    expect(typeof isFinalDisputeStatus).toBe("function");
    expect(typeof isFinalTransferStatus).toBe("function");
    expect(typeof RefundReason).toBe("function");
    expect(typeof UnsupportedProviderError).toBe("function");
    expect(typeof RecurringCadence).toBe("function");
    expect(typeof isRecurring).toBe("function");
    expect(typeof isSubscriptionProvider).toBe("function");
    expect(typeof isFinalSubscriptionStatus).toBe("function");
    expect(typeof isSubscriptionActive).toBe("function");
    expect(typeof isSubscriptionDelinquent).toBe("function");
    expect(typeof createMockClient).toBe("function");
    expect(typeof MockHttpClient).toBe("function");
  });

  it("exports all documented type-only members", () => {
    const types: Record<string, unknown> = {
      Metadata: null as Metadata | null,
      Result: null as Result<unknown, unknown> | null,
      PaymentErrorOptions: null as PaymentErrorOptions | null,
      PaymentClient: null as PaymentClient | null,
      PaymentClientConfig: null as PaymentClientConfig | null,
      Logger: null as Logger | null,
      EventBus: null as EventBus | null,
      EventSubscription: null as EventSubscription | null,
      EventHandler: null as EventHandler | null,
      Unsubscribe: null as Unsubscribe | null,
      Clock: null as Clock | null,
      IdGenerator: null as IdGenerator | null,
      HttpClient: null as HttpClient | null,
      HttpRequest: null as HttpRequest | null,
      HttpResponse: null as HttpResponse | null,
      ProviderCapabilities: null as ProviderCapabilities | null,
      ListQuery: null as ListQuery | null,
      Page: null as Page<unknown> | null,
      HealthStatus: null as HealthStatus | null,
      RefundRequest: null as RefundRequest | null,
      RefundResult: null as RefundResult | null,
      Payment: null as Payment | null,
      PaymentStatus: null as PaymentStatus | null,
      PaymentStatusKind: null as PaymentStatusKind | null,
      PaymentRequest: null as PaymentRequest | null,
      CustomerReference: null as CustomerReference | null,
      PaymentRequestItem: null as PaymentRequestItem | null,
      PaymentChannel: null as PaymentChannel | null,
      PaymentAttempt: null as PaymentAttempt | null,
      Customer: null as Customer | null,
      Refund: null as Refund | null,
      RefundWebhook: null as RefundWebhook | null,
      RefundStatus: null as RefundStatus | null,
      RefundStatusKind: null as RefundStatusKind | null,
      Dispute: null as Dispute | null,
      DisputeStatus: null as DisputeStatus | null,
      DisputeStatusKind: null as DisputeStatusKind | null,
      WebhookEvent: null as WebhookEvent | null,
      PaymentEvent: null as PaymentEvent | null,
      PaymentEventType: null as PaymentEventType | null,
      PaymentInitialized: null as PaymentInitialized | null,
      PaymentPending: null as PaymentPending | null,
      PaymentSucceeded: null as PaymentSucceeded | null,
      PaymentFailed: null as PaymentFailed | null,
      VerificationCompleted: null as VerificationCompleted | null,
      WebhookReceived: null as WebhookReceived | null,
      RefundInitiated: null as RefundInitiated | null,
      RefundSucceeded: null as RefundSucceeded | null,
      RefundFailed: null as RefundFailed | null,
      WebhookInput: null as WebhookInput | null,
      RefundCreateInput: null as RefundCreateInput | null,
      Transfer: null as Transfer | null,
      TransferStatus: null as TransferStatus | null,
      TransferStatusKind: null as TransferStatusKind | null,
      TransferRecipient: null as TransferRecipient | null,
      BankCode: null as BankCode | null,
      ResolveAccountResult: null as ResolveAccountResult | null,
      CreateRecipientInput: null as CreateRecipientInput | null,
      InitiateTransferInput: null as InitiateTransferInput | null,
      TransferInitiated: null as TransferInitiated | null,
      TransferSucceeded: null as TransferSucceeded | null,
      TransferFailed: null as TransferFailed | null,
      TransferReversed: null as TransferReversed | null,
      Product: null as Product | null,
      ProductStatus: null as ProductStatus | null,
      ProductPrice: null as ProductPrice | null,
      PriceType: null as PriceType | null,
      CurrencyPriceOption: null as CurrencyPriceOption | null,
      RecurringInterval: null as RecurringInterval | null,
      Subscription: null as Subscription | null,
      SubscriptionStatus: null as SubscriptionStatus | null,
      SubscriptionStatusKind: null as SubscriptionStatusKind | null,
      PortalSession: null as PortalSession | null,
      ProductService: null as ProductService | null,
      SubscriptionService: null as SubscriptionService | null,
      CustomerService: null as CustomerService | null,
      SubscriptionProvider: null as SubscriptionProvider | null,
      ProviderInstance: null as ProviderInstance | null,
      CreateProductInput: null as CreateProductInput | null,
      UpdateProductInput: null as UpdateProductInput | null,
      ProductListQuery: null as ProductListQuery | null,
      ProductPriceInput: null as ProductPriceInput | null,
      CurrencyPriceInput: null as CurrencyPriceInput | null,
      SubscriptionListQuery: null as SubscriptionListQuery | null,
      UpdateSubscriptionInput: null as UpdateSubscriptionInput | null,
      CancelSubscriptionInput: null as CancelSubscriptionInput | null,
      CreateCustomerInput: null as CreateCustomerInput | null,
      UpdateCustomerInput: null as UpdateCustomerInput | null,
      CustomerListQuery: null as CustomerListQuery | null,
      SubscriptionUpdated: null as SubscriptionUpdated | null,
      SubscriptionCanceled: null as SubscriptionCanceled | null,
      MockResponse: null as MockResponse | null,
      MockClientOptions: null as MockClientOptions | null,
    };

    for (const name of Object.keys(types)) {
      expect(types[name as keyof typeof types]).toBeNull();
    }
  });

  it("ProviderRateLimitError instanceof check works", () => {
    const err = new ProviderRateLimitError("test");
    expect(err instanceof ProviderRateLimitError).toBe(true);
    expect(err instanceof ProviderError).toBe(true);
    expect(err.isRetryable).toBe(true);
    expect(err.httpStatus).toBe(429);
  });

  it("Payment.id is optional", () => {
    const payment: Payment = {
      providerId: Provider("paystack"),
      reference: PaymentReference("order-001"),
      amount: Money({ amount: 100, currency: "NGN" }),
      status: { kind: "initialized" },
      customer: { id: "pending", email: "test@test.com" },
      attempts: [],
      metadata: Object.freeze({}),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    expect(payment.id).toBeUndefined();
  });

  it("Payment has fees, netAmount, accessCode", () => {
    const payment: Payment = {
      providerId: Provider("paystack"),
      reference: PaymentReference("order-001"),
      amount: Money({ amount: 500000, currency: "NGN" }),
      fees: Money({ amount: 7500, currency: "NGN" }),
      netAmount: Money({ amount: 492500, currency: "NGN" }),
      accessCode: "ACC_123",
      status: { kind: "success", paidAt: new Date() },
      customer: { id: "cus_1", email: "test@test.com", name: "John" },
      authorizationUrl: "https://checkout.example.com",
      channel: "card",
      attempts: [],
      metadata: Object.freeze({}),
      createdAt: new Date(),
      updatedAt: new Date(),
      paidAt: new Date(),
    };
    expect(payment.fees?.amount).toBe(7500);
    expect(payment.netAmount?.amount).toBe(492500);
    expect(payment.accessCode).toBe("ACC_123");
  });

  it("PaymentRequest has correlationId", () => {
    const req: PaymentRequest = {
      amount: Money({ amount: 100, currency: "NGN" }),
      customer: { kind: "new", email: "test@test.com" },
      reference: PaymentReference("order-001"),
      correlationId: "corr-xyz",
    };
    expect(req.correlationId).toBe("corr-xyz");
  });

  it("PaymentRequest has idempotencyKey", () => {
    const req: PaymentRequest = {
      amount: Money({ amount: 100, currency: "NGN" }),
      customer: { kind: "new", email: "test@test.com" },
      reference: PaymentReference("order-001"),
      idempotencyKey: "key-123",
    };
    expect(req.idempotencyKey).toBe("key-123");
  });

  it("RefundCreateInput has reference, idempotencyKey, and correlationId", () => {
    const input: RefundCreateInput = {
      paymentId: "12345",
      reason: "test",
      reference: "ref-abc",
      idempotencyKey: "key-456",
      correlationId: "corr-refund",
    };
    expect(input.reference).toBe("ref-abc");
    expect(input.idempotencyKey).toBe("key-456");
    expect(input.correlationId).toBe("corr-refund");
  });

  it("RefundRequest has idempotencyKey and correlationId", () => {
    const req: RefundRequest = {
      paymentId: "123",
      reason: "test",
      reference: "ref-abc",
      idempotencyKey: "key-789",
      correlationId: "corr-rfnd",
    };
    expect(req.idempotencyKey).toBe("key-789");
    expect(req.correlationId).toBe("corr-rfnd");
  });

  it("HttpRequest has correlationId and idempotencyKey", () => {
    const req: HttpRequest = {
      method: "GET",
      url: "https://example.com",
      correlationId: "corr-123",
      idempotencyKey: "key-123",
    };
    expect(req.correlationId).toBe("corr-123");
    expect(req.idempotencyKey).toBe("key-123");
  });

  it("isFinalTransferStatus returns true for final statuses", () => {
    expect(isFinalTransferStatus({ kind: "succeeded", settledAt: new Date() })).toBe(true);
    expect(isFinalTransferStatus({ kind: "failed", reason: "err", failedAt: new Date() })).toBe(true);
    expect(isFinalTransferStatus({ kind: "reversed", reversedAt: new Date() })).toBe(true);
    expect(isFinalTransferStatus({ kind: "pending" })).toBe(false);
    expect(isFinalTransferStatus({ kind: "processing" })).toBe(false);
  });

  it("Currency is a runtime value factory, not just a type", () => {
    expect(typeof Currency).toBe("function");
    expect(Currency("NGN")).toBe("NGN");
    expect(() => Currency("xx")).toThrow();
    expect(() => Currency("NOT_A_CODE")).toThrow();
  });

  it("Currency exposes enum-style constants alongside the validator", () => {
    const ngn: Currency = Currency.NGN;
    const gbp: Currency = Currency.GBP;
    expect(ngn).toBe("NGN");
    expect(gbp).toBe("GBP");
    expect(Currency.USD).toBe("USD");
    expect(Currency.EUR).toBe("EUR");
    expect(Currency.KES).toBe("KES");
    expect(Currency.ZAR).toBe("ZAR");
    expect(Currency.GHS).toBe("GHS");
    expect(Currency.NGN).toBe(Currency("NGN"));
  });

  it("createMockClient returns a seeded client with MockHttpClient", async () => {
    const { client, http } = createMockClient();

    http.on("GET", "transaction", {
      status: 200,
      body: JSON.stringify({
        status: true,
        message: "Transactions retrieved",
        data: [],
        meta: { total: 0, skipped: 0, perPage: 50, page: 1, pageCount: 0 },
      }),
    });

    const result = await client.payments.list({});
    expect(result.ok).toBe(true);
  });

  it("ResolveAccountResult has accountName, accountNumber, and optional bankId", () => {
    const result: ResolveAccountResult = {
      accountName: "John Doe",
      accountNumber: "0123456789",
      bankId: 9,
    };
    expect(result.accountName).toBe("John Doe");
    expect(result.accountNumber).toBe("0123456789");
    expect(result.bankId).toBe(9);

    const minimal: ResolveAccountResult = {
      accountName: "Jane Doe",
      accountNumber: "9876543210",
    };
    expect(minimal.bankId).toBeUndefined();
  });

  it("Transfer has optional transferCode", () => {
    const currency = Currency("NGN");
    const transfer: Transfer = {
      id: "500",
      providerId: Provider("paystack"),
      amount: Money({ amount: 1000000, currency }),
      recipient: {
        code: "RCP_abc123",
        name: "John Doe",
        accountNumber: "0123456789",
        bankCode: "044",
        currency,
        createdAt: new Date(),
        metadata: Object.freeze({}),
      },
      status: { kind: "succeeded", settledAt: new Date() },
      reference: "ref-001",
      transferCode: "TRF_xyz",
      createdAt: new Date(),
      metadata: Object.freeze({}),
    };
    expect(transfer.transferCode).toBe("TRF_xyz");
  });
});
