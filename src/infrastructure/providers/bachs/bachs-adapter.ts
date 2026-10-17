import type {
  CreateRecipientInput,
  HealthStatus,
  InitiateTransferInput,
  ListQuery,
  Page,
  PaymentProvider,
  ProviderCapabilities,
  RefundRequest,
  RefundResult,
  ResolveAccountResult,
} from "../../../application/ports/payment-provider.js";
import type {
  CancelSubscriptionInput,
  CreateCustomerInput,
  CreateProductInput,
  CustomerListQuery,
  ProductListQuery,
  SubscriptionListQuery,
  SubscriptionProvider,
  UpdateCustomerInput,
  UpdateProductInput,
  UpdateSubscriptionInput,
} from "../../../application/ports/subscription-provider.js";
import { createBachsConnection, type BachsConnection } from "./bachs-connection.js";
import { BachsSubscriptionClient } from "./bachs-subscription-client.js";
import type { ProviderConfig, ProviderDeps } from "../../../application/ports/provider-factory.js";
import type { HttpClient } from "../../../application/ports/http-client.js";
import type { Logger } from "../../../application/ports/logger.js";
import type { Clock } from "../../../application/ports/clock.js";
import type { IdGenerator } from "../../../application/ports/id-generator.js";
import type { Provider } from "../../../domain/provider/provider.js";
import type { Payment } from "../../../domain/payment/payment.js";
import type { PaymentRequest } from "../../../domain/payment/payment-request.js";
import type { PaymentReference } from "../../../domain/reference/payment-reference.js";
import type { PaymentChannel } from "../../../domain/payment/payment-channel.js";
import { Currency } from "../../../domain/money/currency.js";
import { Money } from "../../../domain/money/money.js";
import { ValidationError } from "../../../errors/validation-error.js";
import { ProviderError, ProviderBadRequestError } from "../../../errors/provider-error.js";
import type { PaymentError } from "../../../errors/payment-error.js";
import type { WebhookValidationError } from "../../../errors/webhook-validation-error.js";
import type { WebhookEvent } from "../../../domain/webhook/webhook-event.js";
import type { Transfer } from "../../../domain/transfer/transfer.js";
import type { TransferRecipient } from "../../../domain/transfer/transfer-recipient.js";
import type { BankCode } from "../../../domain/transfer/bank-code.js";
import { ok, err, type Result } from "../../../shared/result/result.js";
import {
  mapBachsBankListResponse,
  mapBachsCheckoutSession,
  mapBachsCheckoutSessionCreated,
  mapBachsDestinationResponse,
  mapBachsPaymentListResponse,
  mapBachsPaymentResponse,
  mapBachsPayoutListResponse,
  mapBachsPayoutResponse,
  mapBachsRefundResponse,
} from "./bachs-mapper.js";
import { parseBachsWebhook } from "./bachs-webhook.js";
import { toBachsAmount } from "./bachs-money.js";
import type {
  BachsCreateCheckoutSessionRequest,
  BachsCreateCheckoutSessionResponse,
  BachsCheckoutSessionResponse,
  BachsCreatePayoutDestinationRequest,
  BachsCreatePayoutRequest,
  BachsCreateRefundRequest,
  BachsBankListResponse,
  BachsPaymentListResponse,
  BachsPaymentResponse,
  BachsPayoutDestinationResponse,
  BachsPayoutListResponse,
  BachsPayoutResponse,
  BachsRefundResponse,
  BachsResolveBankAccountRequest,
  BachsResolveBankAccountResponse,
} from "./bachs-types.js";

const DEFAULT_PAGE_SIZE = 50;

/**
 * Bachs collection currencies. Verified against the `price.currency` enum in
 * the Bachs OpenAPI schema.
 */
const COLLECTION_CURRENCIES: ReadonlyArray<Currency> = [
  "USD", "NGN", "GHS", "KES", "MWK", "RWF", "TZS", "UGX", "XAF", "XOF", "ZMW",
].map((code) => code as Currency);

/**
 * Currencies Bachs pays out to. Stablecoin destinations
 * (`USDT_TRC20`, ...) are excluded: they are not ISO 4217 and the domain's
 * `Currency` cannot represent them.
 */
const PAYOUT_CURRENCIES: ReadonlyArray<Currency> = [
  "NGN", "GHS", "KES", "TZS", "UGX", "USD", "GBP", "EUR", "CAD",
].map((code) => code as Currency);

const CHANNELS: ReadonlyArray<PaymentChannel> = [
  "card", "bank_transfer", "mobile_money", "crypto",
];

const BACHS_CAPABILITIES: ProviderCapabilities = {
  supportsAuthorizationUrl: true,
  supportsRecurring: true,
  supportsPartialRefund: true,
  supportsWebhooks: true,
  supportsTransfers: true,
  supportedCurrencies: COLLECTION_CURRENCIES,
  supportedChannels: CHANNELS,
  supportedTransferCurrencies: PAYOUT_CURRENCIES,
};

/** `GET /v1/reference/banks` resolves by country, not by currency. */
const COUNTRY_BY_CURRENCY: Readonly<Record<string, string>> = {
  NGN: "NG",
  GHS: "GH",
  KES: "KE",
  TZS: "TZ",
  UGX: "UG",
  ZMW: "ZM",
  MWK: "MW",
  RWF: "RW",
};

const CARD_CORRIDORS: Readonly<Record<string, string>> = {
  USD: "USD_CARD",
  NGN: "NGN_CARD",
};

const MOMO_CORRIDORS: Readonly<Record<string, string>> = {
  GHS: "MOMO_GHS",
  KES: "MOMO_KES",
  TZS: "MOMO_TZS",
  UGX: "MOMO_UGX",
  XAF: "MOMO_XAF",
  XOF: "MOMO_XOF",
  RWF: "MOMO_RWF",
  MWK: "MOMO_MWK",
  ZMW: "MOMO_ZMW",
};

export class BachsAdapter implements PaymentProvider, SubscriptionProvider {
  readonly id: Provider;
  readonly capabilities: ProviderCapabilities;

  private readonly httpClient: HttpClient;
  private readonly logger: Logger;
  private readonly clock: Clock;
  private readonly idGenerator: IdGenerator;
  private readonly connection: BachsConnection;
  private readonly billing: BachsSubscriptionClient;

  constructor(config: ProviderConfig, deps: ProviderDeps) {
    const connection = createBachsConnection(config);

    this.id = "bachs" as Provider;
    this.capabilities = BACHS_CAPABILITIES;

    this.httpClient = deps.httpClient;
    this.logger = deps.logger;
    this.clock = deps.clock;
    this.idGenerator = deps.idGenerator;
    this.connection = connection;
    this.billing = new BachsSubscriptionClient(connection, deps);

    this.logger.debug("bachs adapter configured", {
      provider: this.id,
      environment: connection.environment,
    });
  }

  async initialize(req: PaymentRequest): Promise<Result<Payment, PaymentError>> {
    const correlationId = req.correlationId ?? this.idGenerator.generate();
    const body = buildCheckoutSessionRequest(req, this.clock.now());

    if (req.channels && !("payment_method_types" in body)) {
      this.logger.warn("bachs cannot restrict to the requested channels; offering all corridors", {
        provider: this.id,
        currency: req.amount.currency,
        channels: req.channels.join(","),
        correlationId,
      });
    }

    this.logger.info("initializing payment", {
      provider: this.id,
      reference: req.reference,
      correlationId,
      amount: String(req.amount.amount),
      currency: req.amount.currency,
    });

    const result = await this.httpClient.send({
      method: "POST",
      url: `${this.connection.baseUrl}/v1/checkout-sessions`,
      headers: this.authHeaders(),
      body: JSON.stringify(body),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
      idempotencyKey: req.idempotencyKey,
    });

    if (!result.ok) {
      this.logger.error("initialize failed", result.error, {
        provider: this.id,
        reference: req.reference,
        correlationId,
      });
      return result;
    }

    try {
      const response = JSON.parse(result.value.body) as BachsCreateCheckoutSessionResponse;
      return ok(mapBachsCheckoutSessionCreated(response, req, this.clock.now()));
    } catch (e) {
      return err(this.mapParseError(e, "initialize response"));
    }
  }

  /**
   * Bachs has no lookup by your own reference on any endpoint. Verification is
   * therefore by provider id: a checkout id (`chk_`) reads the checkout
   * session, and a payment id (`ch_`, `pay_`, `chrg_`) reads the payment.
   * Fulfilment should still come from webhooks, not from this call.
   */
  async verify(reference: PaymentReference): Promise<Result<Payment, PaymentError>> {
    const value = String(reference);

    if (value.startsWith("pay_") || value.startsWith("ch_") || value.startsWith("chrg_")) {
      return this.fetch(value);
    }

    if (!value.startsWith("chk_")) {
      return err(
        new ProviderBadRequestError(
          "Bachs can only verify by checkout id (chk_) or payment id (ch_/pay_/chrg_); keep the id returned by initialize() or sent in the webhook",
          { provider: this.id },
        ),
      );
    }

    const correlationId = this.idGenerator.generate();

    this.logger.info("verifying checkout session", {
      provider: this.id,
      checkoutId: value,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/checkout-sessions/${encodeURIComponent(value)}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as BachsCheckoutSessionResponse;
      return ok(mapBachsCheckoutSession(response));
    } catch (e) {
      return err(this.mapParseError(e, "verify response"));
    }
  }

  async fetch(id: string): Promise<Result<Payment, PaymentError>> {
    const correlationId = this.idGenerator.generate();

    this.logger.info("fetching payment", {
      provider: this.id,
      paymentId: id,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/payments/${encodeURIComponent(id)}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as BachsPaymentResponse;
      return ok(mapBachsPaymentResponse(response));
    } catch (e) {
      return err(this.mapParseError(e, "fetch response"));
    }
  }

  async list(query: ListQuery = {}): Promise<Result<Page<Payment>, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const perPage = query.perPage ?? DEFAULT_PAGE_SIZE;
    const params = new URLSearchParams({ limit: String(perPage) });

    if (query.cursor) {
      params.set("cursor", query.cursor);
    } else if (query.page) {
      params.set("offset", String((query.page - 1) * perPage));
    }
    if (query.status) params.set("status_filter", query.status);

    if (query.from || query.to || query.customer) {
      this.logger.warn("bachs payments list does not support from/to/customer filters; ignoring them", {
        provider: this.id,
        correlationId,
      });
    }

    this.logger.info("listing payments", {
      provider: this.id,
      correlationId,
      query: params.toString(),
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/payments?${params.toString()}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as BachsPaymentListResponse;
      return ok(mapBachsPaymentListResponse(response));
    } catch (e) {
      return err(this.mapParseError(e, "list response"));
    }
  }

  /**
   * Bachs allows one non-failed refund per charge, settles refunds
   * asynchronously, and reports no currency on the refund object. The charge
   * is read first for its currency and for the `is_refundable` pre-check the
   * Bachs docs require.
   */
  async refund(input: RefundRequest): Promise<Result<RefundResult, PaymentError>> {
    const correlationId = input.correlationId ?? this.idGenerator.generate();

    this.logger.info("refunding payment", {
      provider: this.id,
      paymentId: input.paymentId,
      correlationId,
    });

    const chargeResult = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/payments/${encodeURIComponent(input.paymentId)}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!chargeResult.ok) return chargeResult;

    try {
      const charge = JSON.parse(chargeResult.value.body) as BachsPaymentResponse;
      if (charge.is_refundable === false) {
        return err(
          new ProviderBadRequestError(
            `Bachs payment ${input.paymentId} is not refundable`,
            { provider: this.id },
          ),
        );
      }

      const chargeCurrency = Currency(charge.currency);
      const body: BachsCreateRefundRequest = {
        charge_id: input.paymentId,
        reference: input.reference,
        amount: input.amount !== undefined
          ? toBachsAmount(Money({ amount: input.amount, currency: chargeCurrency }))
          : undefined,
        reason: input.reason,
      };

      const result = await this.httpClient.send({
        method: "POST",
        url: `${this.connection.baseUrl}/v1/refunds`,
        headers: this.authHeaders(),
        body: JSON.stringify(body),
        timeoutMs: this.connection.timeoutMs,
        correlationId,
        idempotencyKey: input.idempotencyKey,
      });

      if (!result.ok) return result;

      const response = JSON.parse(result.value.body) as BachsRefundResponse;
      return ok(mapBachsRefundResponse(response, chargeCurrency));
    } catch (e) {
      return err(this.mapParseError(e, "refund response"));
    }
  }

  async fetchRefund(refundId: string): Promise<Result<RefundResult, PaymentError>> {
    const correlationId = this.idGenerator.generate();

    this.logger.info("fetching refund", {
      provider: this.id,
      refundId,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/refunds/${encodeURIComponent(refundId)}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const refund = JSON.parse(result.value.body) as BachsRefundResponse;
      const chargeResult = await this.httpClient.send({
        method: "GET",
        url: `${this.connection.baseUrl}/v1/payments/${encodeURIComponent(refund.charge_id)}`,
        headers: this.authHeaders(),
        timeoutMs: this.connection.timeoutMs,
        correlationId,
      });

      if (!chargeResult.ok) return chargeResult;

      const charge = JSON.parse(chargeResult.value.body) as BachsPaymentResponse;
      return ok(mapBachsRefundResponse(refund, Currency(charge.currency)));
    } catch (e) {
      return err(this.mapParseError(e, "fetch refund response"));
    }
  }

  async parseWebhook(
    headers: Readonly<Record<string, string>>,
    rawBody: string,
  ): Promise<Result<WebhookEvent, WebhookValidationError>> {
    return parseBachsWebhook(
      headers,
      rawBody,
      {
        webhookSecret: this.connection.webhookSecret,
        toleranceSeconds: this.connection.webhookToleranceSeconds,
      },
      this.clock,
    );
  }

  // -------------------------------------------------------------------------
  // SubscriptionProvider — delegated to the billing client
  // -------------------------------------------------------------------------

  listProducts(query: ProductListQuery = {}) {
    return this.billing.listProducts(query);
  }

  fetchProduct(id: string) {
    return this.billing.fetchProduct(id);
  }

  createProduct(input: CreateProductInput) {
    return this.billing.createProduct(input);
  }

  updateProduct(id: string, input: UpdateProductInput) {
    return this.billing.updateProduct(id, input);
  }

  archiveProduct(id: string) {
    return this.billing.archiveProduct(id);
  }

  unarchiveProduct(id: string) {
    return this.billing.unarchiveProduct(id);
  }

  listSubscriptions(query: SubscriptionListQuery = {}) {
    return this.billing.listSubscriptions(query);
  }

  fetchSubscription(id: string) {
    return this.billing.fetchSubscription(id);
  }

  updateSubscription(id: string, input: UpdateSubscriptionInput) {
    return this.billing.updateSubscription(id, input);
  }

  cancelSubscription(id: string, input: CancelSubscriptionInput = {}) {
    return this.billing.cancelSubscription(id, input);
  }

  listCustomers(query: CustomerListQuery = {}) {
    return this.billing.listCustomers(query);
  }

  fetchCustomer(id: string) {
    return this.billing.fetchCustomer(id);
  }

  createCustomer(input: CreateCustomerInput) {
    return this.billing.createCustomer(input);
  }

  updateCustomer(id: string, input: UpdateCustomerInput) {
    return this.billing.updateCustomer(id, input);
  }

  createPortalSession(customerId: string) {
    return this.billing.createPortalSession(customerId);
  }

  async health(): Promise<HealthStatus> {
    const start = Date.now();
    try {
      const result = await this.httpClient.send({
        method: "GET",
        url: `${this.connection.baseUrl}/v1/payments?limit=1`,
        headers: this.authHeaders(),
        timeoutMs: 5_000,
      });
      return {
        healthy: result.ok,
        latencyMs: Date.now() - start,
        timestamp: this.clock.now(),
      };
    } catch {
      return {
        healthy: false,
        latencyMs: Date.now() - start,
        timestamp: this.clock.now(),
      };
    }
  }

  async listBankCodes(input: { currency: Currency }): Promise<Result<ReadonlyArray<BankCode>, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const country = COUNTRY_BY_CURRENCY[input.currency];
    const query = country ? `?country=${country}` : "";

    this.logger.info("listing bank codes", {
      provider: this.id,
      currency: input.currency,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/reference/banks${query}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as BachsBankListResponse;
      return ok(mapBachsBankListResponse(response, input.currency));
    } catch (e) {
      return err(this.mapParseError(e, "bank list response"));
    }
  }

  async resolveAccount(input: { accountNumber: string; bankCode: string; currency: Currency }): Promise<Result<ResolveAccountResult, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const body: BachsResolveBankAccountRequest = {
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      country: COUNTRY_BY_CURRENCY[input.currency],
    };

    this.logger.info("resolving account", {
      provider: this.id,
      bankCode: input.bankCode,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "POST",
      url: `${this.connection.baseUrl}/v1/misc/bank-accounts/resolve`,
      headers: this.authHeaders(),
      body: JSON.stringify(body),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as BachsResolveBankAccountResponse;
      if (!response.resolved) {
        return err(
          new ProviderError(response.message ?? "Account could not be resolved", {
            provider: this.id,
            httpStatus: 422,
            isRetryable: false,
          }),
        );
      }
      return ok({
        accountName: response.account_name ?? "",
        accountNumber: response.account_number ?? input.accountNumber,
      });
    } catch (e) {
      return err(this.mapParseError(e, "resolve account response"));
    }
  }

  async createRecipient(input: CreateRecipientInput): Promise<Result<TransferRecipient, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const body: BachsCreatePayoutDestinationRequest = {
      name: input.name,
      currency: input.currency,
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      metadata: input.metadata ? { ...input.metadata } : undefined,
    };

    this.logger.info("creating payout destination", {
      provider: this.id,
      bankCode: input.bankCode,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "POST",
      url: `${this.connection.baseUrl}/v1/payouts/destinations`,
      headers: this.authHeaders(),
      body: JSON.stringify(body),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as BachsPayoutDestinationResponse;
      return ok(mapBachsDestinationResponse(response, input));
    } catch (e) {
      return err(this.mapParseError(e, "create destination response"));
    }
  }

  async initiateTransfer(input: InitiateTransferInput): Promise<Result<Transfer, PaymentError>> {
    if (input.currency !== input.amount.currency) {
      throw new ValidationError(
        `Transfer currency ${input.currency} does not match amount currency ${input.amount.currency}`,
      );
    }

    const correlationId = input.correlationId ?? this.idGenerator.generate();
    const body: BachsCreatePayoutRequest = {
      destination: input.recipientCode,
      amount: toBachsAmount(input.amount),
      reference: input.reference,
      metadata: input.metadata ? { ...input.metadata } : undefined,
    };

    this.logger.info("initiating payout", {
      provider: this.id,
      reference: input.reference,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "POST",
      url: `${this.connection.baseUrl}/v1/payouts`,
      headers: this.authHeaders(),
      body: JSON.stringify(body),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as BachsPayoutResponse;
      return ok(mapBachsPayoutResponse(response, input.recipientCode));
    } catch (e) {
      return err(this.mapParseError(e, "initiate payout response"));
    }
  }

  async fetchTransfer(id: string): Promise<Result<Transfer, PaymentError>> {
    const correlationId = this.idGenerator.generate();

    this.logger.info("fetching payout", {
      provider: this.id,
      payoutId: id,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/payouts/${encodeURIComponent(id)}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as BachsPayoutResponse;
      return ok(mapBachsPayoutResponse(response, "unknown"));
    } catch (e) {
      return err(this.mapParseError(e, "fetch payout response"));
    }
  }

  async listTransfers(query: ListQuery = {}): Promise<Result<Page<Transfer>, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const perPage = query.perPage ?? DEFAULT_PAGE_SIZE;
    const page = query.page ?? 1;
    const params = new URLSearchParams({
      limit: String(perPage),
      offset: String((page - 1) * perPage),
    });

    this.logger.info("listing payouts", {
      provider: this.id,
      correlationId,
      query: params.toString(),
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/payouts?${params.toString()}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as BachsPayoutListResponse;
      return ok(mapBachsPayoutListResponse(response, { page, perPage }));
    } catch (e) {
      return err(this.mapParseError(e, "list payouts response"));
    }
  }

  private authHeaders(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.connection.secretKey}`,
    };
  }

  private mapParseError(e: unknown, context: string): PaymentError {
    return new ProviderError(
      `Failed to parse ${context}: ${e instanceof Error ? e.message : String(e)}`,
      {
        provider: this.id,
        httpStatus: 502,
        isRetryable: false,
      },
    );
  }
}

/**
 * Builds the checkout session body. Bachs accepts exactly one of
 * `product_cart` and `pricing`: a cart is required to start a subscription,
 * because a recurring checkout needs a recurring catalog product.
 */
function buildCheckoutSessionRequest(
  req: PaymentRequest,
  now: Date,
): BachsCreateCheckoutSessionRequest {
  const productCart = req.products?.length
    ? req.products.map((item) => ({
        product_id: item.productId,
        quantity: item.quantity,
        amount: item.amount ? toBachsAmount(item.amount) : undefined,
      }))
    : undefined;

  return {
    ...(productCart
      ? { product_cart: productCart }
      : {
          pricing: {
            currency: req.amount.currency,
            amount: toBachsAmount(req.amount),
            price_type: "fixed" as const,
          },
        }),
    reference: req.reference,
    success_url: req.callbackUrl,
    customer: mapCustomerRequest(req.customer),
    metadata: req.metadata ? { ...req.metadata } : undefined,
    expires_in_minutes: expiresInMinutes(req.expiresAt, now),
    payment_method_types: req.channels
      ? mapChannelsToCorridors(req.channels, req.amount.currency)
      : undefined,
  };
}

function mapCustomerRequest(
  customer: PaymentRequest["customer"],
): BachsCreateCheckoutSessionRequest["customer"] {
  switch (customer.kind) {
    case "existing":
      return { customer_id: customer.providerCustomerId };
    case "inline":
      return {
        email: customer.customer.email,
        name: customer.customer.name,
        phone_number: customer.customer.phone,
      };
    case "new":
      return {
        email: customer.email,
        name: customer.name,
        phone_number: customer.phone,
      };
  }
}

/**
 * Bachs checkout restrictions are currency-bound corridors (`USD_CARD`,
 * `MOMO_GHS`, ...), a finer grain than the domain's channels. When nothing
 * maps cleanly the restriction is omitted and every enabled corridor is
 * offered, which is safer than rejecting a payable checkout.
 */
function mapChannelsToCorridors(
  channels: ReadonlyArray<PaymentChannel>,
  currencyCode: Currency,
): ReadonlyArray<string> | undefined {
  const corridors = new Set<string>();

  for (const channel of channels) {
    switch (channel) {
      case "card": {
        const corridor = CARD_CORRIDORS[currencyCode];
        if (corridor) corridors.add(corridor);
        break;
      }
      case "bank_transfer":
        if (currencyCode === "NGN") corridors.add("NGN_BANK_TRANSFER");
        break;
      case "mobile_money": {
        const corridor = MOMO_CORRIDORS[currencyCode];
        if (corridor) corridors.add(corridor);
        break;
      }
      default:
        break;
    }
  }

  return corridors.size > 0 ? [...corridors] : undefined;
}

/** Bachs caps checkout sessions at 24 hours; 60 minutes is its default. */
function expiresInMinutes(expiresAt: Date | undefined, now: Date): number | undefined {
  if (!expiresAt) return undefined;
  const minutes = Math.ceil((expiresAt.getTime() - now.getTime()) / 60_000);
  return Math.min(Math.max(minutes, 1), 1440);
}
