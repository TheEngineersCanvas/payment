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
  TransferQuote,
  TransferQuoteInput,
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
import type { Money } from "../../../domain/money/money.js";
import { ValidationError } from "../../../errors/validation-error.js";
import { ProviderError, ProviderBadRequestError } from "../../../errors/provider-error.js";
import type { PaymentError } from "../../../errors/payment-error.js";
import type { WebhookValidationError } from "../../../errors/webhook-validation-error.js";
import type { WebhookEvent } from "../../../domain/webhook/webhook-event.js";
import type { Transfer } from "../../../domain/transfer/transfer.js";
import type { TransferRecipient } from "../../../domain/transfer/transfer-recipient.js";
import type { BankCode } from "../../../domain/transfer/bank-code.js";
import { ok, err, type Result } from "../../../shared/result/result.js";
import { mapMapperError } from "../../../shared/errors/mapper-error.js";
import {
  mapBachsBankListResponse,
  mapBachsChargeSettlement,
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
import { fromBachsAmount, toBachsAmount } from "./bachs-money.js";
import { resolveBachsPagination } from "./bachs-pagination.js";
import type {
  BachsChargeStatusResponse,
  BachsCreateCheckoutSessionRequest,
  BachsMerchantIntent,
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
  BachsPayoutQuoteRequest,
  BachsPayoutQuoteResponse,
  BachsPayoutResponse,
  BachsRefundResponse,
  BachsResolveBankAccountRequest,
  BachsResolveBankAccountResponse,
} from "./bachs-types.js";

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
  // Bachs documents `Idempotency-Key` on public POST/PATCH and a per-refund
  // `idempotency_key`, so retries are deduplicated by the provider.
  supportsIdempotencyKey: true,
  supportedCurrencies: COLLECTION_CURRENCIES,
  supportedChannels: CHANNELS,
  supportedTransferCurrencies: PAYOUT_CURRENCIES,
};

/**
 * `GET /v1/reference/banks` resolves by country, not by currency, and falls
 * back to the platform's own country when none is given — which would label
 * another country's banks with the requested currency.
 */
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

    if (req.channels && !body.payment_method_types) {
      this.logger.warn("bachs cannot restrict to the requested channels; offering all corridors", {
        provider: this.id,
        currency: req.amount?.currency ?? "unknown",
        channels: req.channels.join(","),
        correlationId,
      });
    }

    this.logger.info("initializing payment", {
      provider: this.id,
      reference: req.reference,
      correlationId,
      // A catalog checkout is priced by Bachs, so the amount may be unknown here.
      amount: req.amount ? String(req.amount.amount) : "provider-priced",
      currency: req.amount?.currency ?? "unknown",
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
      return err(mapMapperError(e, { provider: this.id, context: "initialize response" }));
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
      return err(mapMapperError(e, { provider: this.id, context: "verify response" }));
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
      return err(mapMapperError(e, { provider: this.id, context: "fetch response" }));
    }
  }

  async list(query: ListQuery = {}): Promise<Result<Page<Payment>, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const { limit, offset, clamped } = resolveBachsPagination(query);
    const params = new URLSearchParams({ limit: String(limit) });

    if (clamped) {
      this.logger.warn("perPage clamped to the provider maximum", {
        provider: this.id,
        requested: String(query.perPage),
        limit,
        correlationId,
      });
    }

    if (query.cursor) {
      params.set("cursor", query.cursor);
    } else if (query.page) {
      params.set("offset", String(offset));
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
      return err(mapMapperError(e, { provider: this.id, context: "list response" }));
    }
  }

  /**
   * Bachs allows one non-failed refund per charge and settles refunds
   * asynchronously. The charge is read first for its `is_refundable`
   * pre-check, and the settlement side is read for the currency a partial
   * refund must be expressed in (it differs from the charge currency
   * whenever Bachs' adaptive pricing converts the charge).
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
      const settlement = await this.resolveSettlement(input.paymentId, correlationId);
      const refundCurrency = settlement ?? chargeCurrency;

      if (settlement && settlement !== chargeCurrency) {
        this.logger.info("refund sized in the settlement currency", {
          provider: this.id,
          chargeCurrency,
          settlementCurrency: settlement,
          correlationId,
        });
      }

      if (input.amount && input.amount.currency !== refundCurrency) {
        return err(
          new ValidationError(
            `Refund amount is in ${input.amount.currency} but Bachs refunds payment ${input.paymentId} in ${refundCurrency}; pass the amount in ${refundCurrency}`,
          ),
        );
      }

      const body: BachsCreateRefundRequest = {
        charge_id: input.paymentId,
        reference: input.reference,
        amount: input.amount ? toBachsAmount(input.amount) : undefined,
        reason: input.reason,
        idempotency_key: input.idempotencyKey,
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
      return ok(mapBachsRefundResponse(response, refundCurrency));
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "refund response" }));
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
      const currency = await this.resolveRefundCurrency(refund.charge_id, correlationId);
      if (!currency.ok) return currency;

      return ok(mapBachsRefundResponse(refund, currency.value));
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "fetch refund response" }));
    }
  }

  async createTransferQuote(
    input: TransferQuoteInput,
  ): Promise<Result<TransferQuote, PaymentError>> {
    const correlationId = this.idGenerator.generate();

    if (input.fromCurrency === input.toCurrency) {
      return err(
        new ValidationError(
          `A payout quote converts between two currencies; ${input.fromCurrency} to ${input.fromCurrency} needs none (send the payout amount directly)`,
        ),
      );
    }

    const body: BachsPayoutQuoteRequest = {
      from_currency: input.fromCurrency,
      to_currency: input.toCurrency,
      amount: toBachsAmount(input.amount),
    };

    this.logger.info("creating payout quote", {
      provider: this.id,
      fromCurrency: input.fromCurrency,
      toCurrency: input.toCurrency,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "POST",
      url: `${this.connection.baseUrl}/v1/payouts/quotes`,
      headers: this.authHeaders(),
      body: JSON.stringify(body),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as BachsPayoutQuoteResponse;
      return ok({
        id: response.quote_id,
        providerId: this.id,
        fromCurrency: Currency(response.from_currency),
        toCurrency: Currency(response.to_currency),
        fromAmount: fromBachsQuoteAmount(response.from_amount, response.from_currency),
        toAmount: fromBachsQuoteAmount(response.to_amount, response.to_currency),
        exchangeRate: response.exchange_rate,
        expiresAt: response.expires_at ? new Date(response.expires_at) : undefined,
      });
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "payout quote response" }));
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
      if (!result.ok) {
        // Health is a boolean on purpose, but swallowing the reason makes a
        // failing probe impossible to diagnose from logs.
        this.logger.warn("health check failed", {
          provider: this.id,
          code: result.error.code,
          httpStatus: result.error.httpStatus,
          message: result.error.message,
        });
      }
      return {
        healthy: result.ok,
        latencyMs: Date.now() - start,
        timestamp: this.clock.now(),
      };
    } catch (error) {
      this.logger.warn("health check threw", {
        provider: this.id,
        message: error instanceof Error ? error.message : String(error),
      });
      return {
        healthy: false,
        latencyMs: Date.now() - start,
        timestamp: this.clock.now(),
      };
    }
  }

  /**
   * Banks are resolved by country: `/v1/reference/banks` falls back to the
   * platform's own country (or 400s) when none is given, so labelling the
   * response with an unrelated currency would be wrong. The country comes from
   * the caller when given, and from the currency map otherwise.
   */
  async listBankCodes(input: {
    readonly currency: Currency;
    readonly country?: string;
  }): Promise<Result<ReadonlyArray<BankCode>, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const country = input.country ?? COUNTRY_BY_CURRENCY[input.currency];

    if (!country) {
      return err(
        new ValidationError(
          `Bachs lists banks by country, and ${input.currency} does not identify one; pass { currency, country: "NG" }`,
        ),
      );
    }

    this.logger.info("listing bank codes", {
      provider: this.id,
      currency: input.currency,
      country,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/reference/banks?country=${encodeURIComponent(country)}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as BachsBankListResponse;
      return ok(mapBachsBankListResponse(response, input.currency));
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "bank list response" }));
    }
  }

  async resolveAccount(input: {
    readonly accountNumber: string;
    readonly bankCode: string;
    readonly currency: Currency;
    readonly country?: string;
  }): Promise<Result<ResolveAccountResult, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const country = input.country ?? COUNTRY_BY_CURRENCY[input.currency];
    const body: BachsResolveBankAccountRequest = {
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      country,
    };

    this.logger.info("resolving account", {
      provider: this.id,
      bankCode: input.bankCode,
      country,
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
      return err(mapMapperError(e, { provider: this.id, context: "resolve account response" }));
    }
  }

  async createRecipient(input: CreateRecipientInput): Promise<Result<TransferRecipient, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const body = buildPayoutDestinationRequest(input);

    this.logger.info("creating payout destination", {
      provider: this.id,
      type: body.type,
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
      return ok(mapBachsDestinationResponse(response, input, this.clock.now()));
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "create destination response" }));
    }
  }

  async initiateTransfer(input: InitiateTransferInput): Promise<Result<Transfer, PaymentError>> {
    const hasAmount = input.amount !== undefined;
    const hasQuote = input.quoteId !== undefined;

    if (hasAmount === hasQuote) {
      throw new ValidationError(
        "A Bachs payout takes exactly one of amount (same-currency) or quoteId (cross-currency)",
      );
    }

    if (input.amount && input.currency !== input.amount.currency) {
      throw new ValidationError(
        `Transfer currency ${input.currency} does not match amount currency ${input.amount.currency}`,
      );
    }

    if (input.reference.length > 128) {
      throw new ValidationError(
        `Bachs payout references are limited to 128 characters (got ${input.reference.length})`,
      );
    }

    if (input.accountReference) {
      this.logger.warn("accountReference is ignored by Bachs (Paystack-only field)", {
        provider: this.id,
        correlationId: input.correlationId ?? "unknown",
      });
    }

    const correlationId = input.correlationId ?? this.idGenerator.generate();
    const body: BachsCreatePayoutRequest = {
      destination: input.recipientCode,
      amount: input.amount ? toBachsAmount(input.amount) : undefined,
      quote_id: input.quoteId,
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
      const now = this.clock.now();
      const recipient = await this.lookupDestination(response.destination, now);
      return ok(mapBachsPayoutResponse(response, recipient?.code ?? input.recipientCode, now));
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "initiate payout response" }));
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
      const now = this.clock.now();
      // A payout carries the destination id only; the details live on the
      // destination endpoint, so enrich the recipient when we can.
      const recipient = await this.lookupDestination(response.destination, now);
      const transfer = mapBachsPayoutResponse(response, recipient?.code ?? "unknown", now);
      return ok(recipient ? { ...transfer, recipient } : transfer);
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "fetch payout response" }));
    }
  }

  async listTransfers(query: ListQuery = {}): Promise<Result<Page<Transfer>, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const page = query.page ?? 1;
    const { limit, offset, clamped } = resolveBachsPagination(query);
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });

    if (clamped) {
      this.logger.warn("perPage clamped to the provider maximum", {
        provider: this.id,
        requested: String(query.perPage),
        limit,
        correlationId,
      });
    }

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
      return ok(mapBachsPayoutListResponse(response, { page, perPage: limit, now: this.clock.now() }));
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "list payouts response" }));
    }
  }

  /**
   * Resolves the settlement currency for a charge.
   *
   * `GET /v1/payments/charges/{charge_id}` publishes it, but it accepts only a
   * charge id (`ch_`/`chrg_`): passing a checkout id (`chk_`) returns
   * `404 Charge not found` (verified against the sandbox). A caller who only
   * holds the checkout id is therefore served from the payment's own currency,
   * which is the same currency for every non-converted charge.
   */
  private async resolveSettlement(
    chargeId: string,
    correlationId: string,
  ): Promise<Currency | undefined> {
    if (!chargeId.startsWith("ch_") && !chargeId.startsWith("chrg_")) {
      this.logger.debug("charge-status needs a charge id; skipping settlement lookup", {
        provider: this.id,
        chargeId,
        correlationId,
      });
      return undefined;
    }

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/payments/charges/${encodeURIComponent(chargeId)}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!result.ok) {
      this.logger.warn("settlement currency unavailable; falling back to the charge currency", {
        provider: this.id,
        chargeId,
        correlationId,
        error: result.error.code,
      });
      return undefined;
    }

    try {
      const response = JSON.parse(result.value.body) as BachsChargeStatusResponse;
      return mapBachsChargeSettlement(response)?.settlementCurrency;
    } catch {
      return undefined;
    }
  }

  /**
   * `GET /v1/refunds/{id}` carries no currency, so it is read from the
   * settlement side of the charge, falling back to the payment's own currency.
   */
  private async resolveRefundCurrency(
    chargeId: string,
    correlationId: string,
  ): Promise<Result<Currency, PaymentError>> {
    const settlement = await this.resolveSettlement(chargeId, correlationId);
    if (settlement) return ok(settlement);

    const paymentResult = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/payments/${encodeURIComponent(chargeId)}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
      correlationId,
    });

    if (!paymentResult.ok) return paymentResult;

    try {
      const payment = JSON.parse(paymentResult.value.body) as BachsPaymentResponse;
      return ok(Currency(payment.currency));
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "refund currency lookup" }));
    }
  }

  /** Best-effort destination lookup; a failure must never fail the payout read. */
  private async lookupDestination(
    destinationId: string | null | undefined,
    now: Date,
  ): Promise<TransferRecipient | undefined> {
    if (!destinationId) return undefined;

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.connection.baseUrl}/v1/payouts/destinations/${encodeURIComponent(destinationId)}`,
      headers: this.authHeaders(),
      timeoutMs: this.connection.timeoutMs,
    });

    if (!result.ok) return undefined;

    try {
      const destination = JSON.parse(result.value.body) as BachsPayoutDestinationResponse;
      return mapBachsDestinationResponse(destination, {
        name: destination.name,
        accountNumber: destination.account_number ?? "",
        bankCode: destination.bank_code ?? "",
        currency: destination.currency as Currency,
      }, now);
    } catch {
      return undefined;
    }
  }

  private authHeaders(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.connection.secretKey}`,
    };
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

  let pricing: BachsMerchantIntent | undefined;
  if (!productCart) {
    const amount = req.amount;
    if (!amount) {
      // Unreachable through `PaymentRequest`: a request carries either an
      // amount or a cart.
      throw new ValidationError("A Bachs checkout session needs either an amount or a product cart");
    }
    pricing = {
      currency: amount.currency,
      amount: toBachsAmount(amount),
      price_type: "fixed" as const,
    };
  }

  // Corridor restrictions are currency-bound, and a cart's currency is not
  // known until the checkout resolves it: the restriction is omitted and
  // `initialize` warns.
  const corridorCurrency = req.amount?.currency;

  return {
    ...(productCart ? { product_cart: productCart } : { pricing }),
    reference: req.reference,
    success_url: req.callbackUrl,
    customer: mapCustomerRequest(req.customer),
    metadata: req.metadata ? { ...req.metadata } : undefined,
    expires_in_minutes: expiresInMinutes(req.expiresAt, now),
    payment_method_types: req.channels && corridorCurrency
      ? mapChannelsToCorridors(req.channels, corridorCurrency)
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
 * offered, which is safer than rejecting a payable checkout — `initialize`
 * warns when that happens.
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

/**
 * Validates a destination for its type. Bachs accepts bank accounts and
 * mobile-money wallets; crypto wallets are asset+network pairs the domain
 * cannot represent, so they are not offered rather than approximated.
 */
function buildPayoutDestinationRequest(
  input: CreateRecipientInput,
): BachsCreatePayoutDestinationRequest {
  const type = input.type ?? "bank_account";

  if (type === "mobile_money" && !input.phoneNumber) {
    throw new ValidationError(
      'A mobile-money payout destination needs phoneNumber (the wallet number); pass { type: "mobile_money", phoneNumber }',
    );
  }

  return {
    name: input.name,
    currency: input.currency,
    type,
    account_number: input.accountNumber,
    bank_code: input.bankCode,
    account_name: input.accountName,
    bank_name: input.bankName,
    phone_number: input.phoneNumber,
    mobile_provider: input.mobileProvider,
    sort_code: input.sortCode,
    routing_number: input.routingNumber,
    scheme: input.scheme,
    metadata: input.metadata ? { ...input.metadata } : undefined,
  };
}

/** Bachs caps checkout sessions at 24 hours; 60 minutes is its default. */
function expiresInMinutes(expiresAt: Date | undefined, now: Date): number | undefined {
  if (!expiresAt) return undefined;
  const minutes = Math.ceil((expiresAt.getTime() - now.getTime()) / 60_000);
  return Math.min(Math.max(minutes, 1), 1440);
}

/** Quote amounts arrive as major-unit decimal strings in their own currency. */
function fromBachsQuoteAmount(value: string, currency: string): Money {
  return fromBachsAmount(value, Currency(currency));
}
