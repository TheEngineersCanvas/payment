import type {
  PaymentProvider,
  ProviderCapabilities,
  ListQuery,
  Page,
  HealthStatus,
  RefundRequest,
  RefundResult,
  CreateRecipientInput,
  InitiateTransferInput,
  ResolveAccountResult,
} from "../../../application/ports/payment-provider.js";
import type { Provider } from "../../../domain/provider/provider.js";
import type { Payment } from "../../../domain/payment/payment.js";
import type { PaymentRequest } from "../../../domain/payment/payment-request.js";
import type { PaymentReference } from "../../../domain/reference/payment-reference.js";
import type { Currency } from "../../../domain/money/currency.js";
import type { WebhookEvent } from "../../../domain/webhook/webhook-event.js";
import type { Transfer } from "../../../domain/transfer/transfer.js";
import type { TransferRecipient } from "../../../domain/transfer/transfer-recipient.js";
import type { BankCode } from "../../../domain/transfer/bank-code.js";
import type { HttpClient } from "../../../application/ports/http-client.js";
import type { Logger } from "../../../application/ports/logger.js";
import type { Clock } from "../../../application/ports/clock.js";
import type { EventBus } from "../../../application/ports/event-bus.js";
import type { IdGenerator } from "../../../application/ports/id-generator.js";
import type { WebhookVerifier } from "../../../application/ports/webhook-verifier.js";
import { ok, err, type Result } from "../../../shared/result/result.js";
import { mapMapperError } from "../../../shared/errors/mapper-error.js";
import { ProviderError } from "../../../errors/provider-error.js";
import { UnsupportedProviderError } from "../../../errors/unsupported-provider-error.js";
import { ValidationError } from "../../../errors/validation-error.js";
import type { PaymentError } from "../../../errors/payment-error.js";
import type { WebhookValidationError } from "../../../errors/webhook-validation-error.js";
import type { ProviderConfig } from "../../../application/ports/provider-factory.js";
import type {
  PaystackInitializeResponse,
  PaystackVerifyResponse,
  PaystackListResponse,
  PaystackInitializeRequest,
  PaystackRefundResponse,
} from "./paystack-types.js";
import {
  mapInitializeResponse,
  mapPaystackResponseToPayment,
  mapPaystackListResponse,
  mapPaystackRefundResponse,
} from "./paystack-mapper.js";
import { parsePaystackWebhook } from "./paystack-webhook.js";
import type {
  PaystackBankListResponse,
  PaystackResolveAccountResponse,
  PaystackCreateRecipientRequest,
  PaystackCreateRecipientResponse,
  PaystackTransferRequest,
  PaystackTransferResponse,
  PaystackTransferListResponse,
} from "./paystack-transfer-types.js";
import {
  mapPaystackBankListResponse,
  mapPaystackCreateRecipientResponse,
  mapPaystackRecipient,
  mapPaystackTransferResponse,
  mapPaystackTransferListResponse,
} from "./paystack-transfer-mapper.js";

const PAYSTACK_BASE_URL = "https://api.paystack.co";

/**
 * Recipient types are country-specific. The documented values are `nuban`
 * (Nigeria, and USD accounts), `ghipss` (Ghanaian banks), `basa` (South
 * Africa) and `mobile_money` (wallets).
 */
const PAYSTACK_BANK_TYPES_BY_CURRENCY: Readonly<Record<string, string>> = {
  NGN: "nuban",
  USD: "nuban",
  GHS: "ghipss",
  ZAR: "basa",
};

/**
 * Paystack documents transfer references as 16-50 characters of lowercase
 * letters, digits, `-` and `_`. Validating locally turns a provider 400 into
 * an actionable error before any request is sent.
 */
const PAYSTACK_TRANSFER_REFERENCE_RE = /^[a-z0-9_-]{16,50}$/;

const BANK_PAGE_SIZE = 100;
/**
 * A defensive ceiling for bank pagination. Paystack's full bank list is a few
 * hundred entries, so ten pages is far beyond any real response; hitting it
 * means the provider changed its pagination contract.
 */
const MAX_BANK_PAGES = 10;

const PAYSTACK_CAPABILITIES: ProviderCapabilities = {
  supportsAuthorizationUrl: true,
  supportsRecurring: true,
  supportsPartialRefund: true,
  supportsWebhooks: true,
  supportsTransfers: true,
  // Paystack documents no Idempotency-Key header: dedupe relies on unique
  // references, and a retried refund can duplicate the effect.
  supportsIdempotencyKey: false,
  supportedCurrencies: [
    "NGN" as Currency,
    "GHS" as Currency,
    "ZAR" as Currency,
    "KES" as Currency,
    "USD" as Currency,
  ],
  supportedChannels: ["card", "bank", "ussd", "qr", "mobile_money", "bank_transfer"],
  supportedTransferCurrencies: [
    "NGN" as Currency,
    "GHS" as Currency,
    "ZAR" as Currency,
    "KES" as Currency,
  ],
};

export class PaystackAdapter implements PaymentProvider {
  readonly id: Provider;
  readonly capabilities: ProviderCapabilities;

  private readonly httpClient: HttpClient;
  private readonly logger: Logger;
  private readonly clock: Clock;
  private readonly eventBus: EventBus;
  private readonly idGenerator: IdGenerator;
  private readonly webhookVerifier: WebhookVerifier;
  private readonly secretKey: string;
  private readonly webhookSecret: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: ProviderConfig, deps: PaystackAdapterDeps) {
    this.id = "paystack" as Provider;
    this.capabilities = PAYSTACK_CAPABILITIES;

    this.httpClient = deps.httpClient;
    this.logger = deps.logger;
    this.clock = deps.clock;
    this.eventBus = deps.eventBus;
    this.idGenerator = deps.idGenerator;
    this.webhookVerifier = deps.webhookVerifier;
    this.secretKey = config.secretKey;
    this.webhookSecret = config.webhookSecret ?? config.secretKey;
    this.baseUrl = config.baseUrl ?? PAYSTACK_BASE_URL;
    this.timeoutMs = config.timeoutMs ?? 30_000;
  }

  async initialize(req: PaymentRequest): Promise<Result<Payment, PaymentError>> {
    if (req.products && req.products.length > 0) {
      return err(
        new UnsupportedProviderError(
          "Paystack does not support catalog checkouts; product-based checkouts need a provider with the subscription capability (Bachs)",
          { provider: this.id },
        ),
      );
    }

    // Paystack's initialize requires an email; an existing-customer reference
    // carries none, so fail locally with actionable guidance instead of sending
    // `email: "unknown"` and surfacing the provider's validation error.
    if (req.customer.kind === "existing") {
      return err(
        new ValidationError(
          'Paystack cannot initialize from an existing customer id because the API requires an email; pass { kind: "new", email } or { kind: "inline", customer }',
        ),
      );
    }

    const amount = req.amount;
    if (!amount) {
      // Unreachable through `PaymentRequest` (this provider rejects carts
      // above), but the request type permits an amount-less cart request.
      throw new ValidationError("Paystack initialize requires an amount");
    }

    const payload: PaystackInitializeRequest = {
      amount: amount.amount,
      email: getEmail(req.customer),
      reference: req.reference,
      currency: amount.currency,
      callback_url: req.callbackUrl,
      channels: req.channels ? req.channels.slice() : undefined,
      metadata: req.metadata
        ? (req.metadata as Readonly<Record<string, string | number | boolean>>)
        : undefined,
    };

    const correlationId = req.correlationId ?? this.idGenerator.generate();

    this.logger.info("initializing payment", {
      provider: "paystack",
      reference: req.reference,
      correlationId,
      amount: String(amount.amount),
      currency: amount.currency,
    });

    const result = await this.httpClient.send({
      method: "POST",
      url: `${this.baseUrl}/transaction/initialize`,
      headers: this.authHeaders(),
      body: JSON.stringify(payload),
      timeoutMs: this.timeoutMs,
      correlationId,
      idempotencyKey: req.idempotencyKey,
    });

    if (!result.ok) {
      this.logger.error("initialize failed", result.error, {
        provider: "paystack",
        reference: req.reference,
        correlationId,
      });
      return result;
    }

    try {
      const response = JSON.parse(result.value.body) as PaystackInitializeResponse;
      const payment = mapInitializeResponse(response, req);
      return ok(payment);
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "initialize response" }));
    }
  }

  async verify(reference: PaymentReference): Promise<Result<Payment, PaymentError>> {
    const correlationId = this.idGenerator.generate();

    this.logger.info("verifying payment", {
      provider: "paystack",
      reference,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.baseUrl}/transaction/verify/${encodeURIComponent(reference)}`,
      headers: this.authHeaders(),
      timeoutMs: this.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as PaystackVerifyResponse;
      const payment = mapPaystackResponseToPayment(response);
      return ok(payment);
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "verify response" }));
    }
  }

  async fetch(id: string): Promise<Result<Payment, PaymentError>> {
    const correlationId = this.idGenerator.generate();

    this.logger.info("fetching payment", {
      provider: "paystack",
      paymentId: id,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.baseUrl}/transaction/${encodeURIComponent(id)}`,
      headers: this.authHeaders(),
      timeoutMs: this.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as PaystackVerifyResponse;
      const payment = mapPaystackResponseToPayment(response);
      return ok(payment);
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "fetch response" }));
    }
  }

  async list(query: ListQuery = {}): Promise<Result<Page<Payment>, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const params = new URLSearchParams();

    if (query.perPage) params.set("perPage", String(query.perPage));
    if (query.page) params.set("page", String(query.page));
    if (query.from) params.set("from", query.from.toISOString());
    if (query.to) params.set("to", query.to.toISOString());
    if (query.status) params.set("status", query.status);
    if (query.customer) params.set("customer", query.customer);

    const queryStr = params.toString();
    const url = `${this.baseUrl}/transaction${queryStr ? `?${queryStr}` : ""}`;

    this.logger.info("listing payments", {
      provider: "paystack",
      correlationId,
      query: queryStr,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url,
      headers: this.authHeaders(),
      timeoutMs: this.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as PaystackListResponse;
      const page = mapPaystackListResponse(response);
      return ok(page);
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "list response" }));
    }
  }

  /**
   * Paystack has no `currency` on the refund object but accepts one on the
   * request, so the currency of the caller's `Money` is forwarded rather than
   * silently reinterpreted in the charge currency.
   */
  async refund(input: RefundRequest): Promise<Result<RefundResult, PaymentError>> {
    const correlationId = input.correlationId ?? this.idGenerator.generate();

    const body = JSON.stringify({
      transaction: input.paymentId,
      amount: input.amount?.amount,
      currency: input.amount?.currency,
      merchant_note: input.reason,
    });

    this.logger.info("refunding payment", {
      provider: "paystack",
      paymentId: input.paymentId,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "POST",
      url: `${this.baseUrl}/refund`,
      headers: this.authHeaders(),
      body,
      timeoutMs: this.timeoutMs,
      correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as PaystackRefundResponse;
      const refund = mapPaystackRefundResponse(response, this.clock.now());
      return ok(refund);
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "refund response" }));
    }
  }

  async parseWebhook(
    headers: Readonly<Record<string, string>>,
    rawBody: string,
    signature?: string,
  ): Promise<Result<WebhookEvent, WebhookValidationError>> {
    return parsePaystackWebhook(
      headers,
      rawBody,
      this.webhookSecret,
      this.clock.now(),
      signature,
    );
  }

  async fetchRefund(refundId: string): Promise<Result<RefundResult, PaymentError>> {
    const correlationId = this.idGenerator.generate();

    this.logger.info("fetching refund", {
      provider: "paystack",
      refundId,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.baseUrl}/refund/${encodeURIComponent(refundId)}`,
      headers: this.authHeaders(),
      timeoutMs: this.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as PaystackRefundResponse;
      const refund = mapPaystackRefundResponse(response, this.clock.now());
      return ok(refund);
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "fetch refund response" }));
    }
  }

  /**
   * `GET /bank` paginates by cursor and caps `perPage` at 100, so a single
   * request silently drops the rest of the list. Follow `meta.next` until the
   * provider stops offering one, with a defensive page ceiling.
   */
  async listBankCodes(input: { currency: Currency }): Promise<Result<ReadonlyArray<BankCode>, PaymentError>> {
    const correlationId = this.idGenerator.generate();

    this.logger.info("listing bank codes", {
      provider: this.id,
      currency: input.currency,
      correlationId,
    });

    const banks: BankCode[] = [];
    let cursor: string | undefined;
    let truncated = false;

    for (let page = 1; page <= MAX_BANK_PAGES; page++) {
      const params = new URLSearchParams({
        currency: input.currency,
        perPage: String(BANK_PAGE_SIZE),
        use_cursor: "true",
      });
      if (cursor) params.set("next", cursor);

      const result = await this.httpClient.send({
        method: "GET",
        url: `${this.baseUrl}/bank?${params.toString()}`,
        headers: this.authHeaders(),
        timeoutMs: this.timeoutMs,
        correlationId,
      });

      if (!result.ok) return result;

      let next: string | undefined;
      try {
        const response = JSON.parse(result.value.body) as PaystackBankListResponse;
        banks.push(...mapPaystackBankListResponse(response));
        next = response.meta?.next ?? undefined;
      } catch (e) {
        return err(mapMapperError(e, { provider: this.id, context: "bank list response" }));
      }

      if (!next) break;
      cursor = next;
      if (page === MAX_BANK_PAGES) truncated = true;
    }

    if (truncated) {
      this.logger.warn("bank list truncated", {
        provider: this.id,
        currency: input.currency,
        pages: MAX_BANK_PAGES,
        correlationId,
      });
    }

    return ok(Object.freeze(banks));
  }

  async resolveAccount(input: { accountNumber: string; bankCode: string; currency: Currency }): Promise<Result<ResolveAccountResult, PaymentError>> {
    const correlationId = this.idGenerator.generate();

    const params = new URLSearchParams({
      account_number: input.accountNumber,
      bank_code: input.bankCode,
    });

    this.logger.info("resolving account", {
      provider: this.id,
      bankCode: input.bankCode,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.baseUrl}/bank/resolve?${params.toString()}`,
      headers: this.authHeaders(),
      timeoutMs: this.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as PaystackResolveAccountResponse;
      if (!response.status) {
        return err(new ProviderError(response.message, {
          provider: this.id,
          httpStatus: 422,
          isRetryable: false,
        }));
      }
      return ok({
        accountName: response.data.account_name,
        accountNumber: response.data.account_number,
        bankId: response.data.bank_id,
      });
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "resolve account response" }));
    }
  }

  async createRecipient(input: CreateRecipientInput): Promise<Result<TransferRecipient, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const type = resolveRecipientType(input);

    const body: PaystackCreateRecipientRequest = {
      type,
      name: input.name,
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      currency: input.currency,
      metadata: input.metadata
        ? (input.metadata as Readonly<Record<string, string | number | boolean>>)
        : undefined,
    };

    this.logger.info("creating transfer recipient", {
      provider: this.id,
      bankCode: input.bankCode,
      type,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "POST",
      url: `${this.baseUrl}/transferrecipient`,
      headers: this.authHeaders(),
      body: JSON.stringify(body),
      timeoutMs: this.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as PaystackCreateRecipientResponse;
      const recipient = mapPaystackCreateRecipientResponse(response, this.clock.now());
      return ok(recipient);
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "create recipient response" }));
    }
  }

  async initiateTransfer(input: InitiateTransferInput): Promise<Result<Transfer, PaymentError>> {
    if (input.quoteId) {
      return err(
        new UnsupportedProviderError(
          "Paystack payouts are always in the transfer currency; quoteId is only supported by providers with cross-currency payouts (Bachs)",
          { provider: this.id },
        ),
      );
    }

    const amount = input.amount;
    if (!amount) {
      throw new ValidationError(
        "Paystack payouts require an amount: pass amount, or a quoteId for a provider that supports cross-currency payouts",
      );
    }

    if (input.currency !== amount.currency) {
      throw new ValidationError(
        `Transfer currency ${input.currency} does not match amount currency ${amount.currency}`,
      );
    }

    assertTransferReference(input.reference);

    const correlationId = input.correlationId ?? this.idGenerator.generate();

    const body: PaystackTransferRequest = {
      source: "balance",
      amount: amount.amount,
      recipient: input.recipientCode,
      reference: input.reference,
      reason: input.reason,
      currency: input.currency,
      account_reference: input.accountReference,
    };

    this.logger.info("initiating transfer", {
      provider: this.id,
      reference: input.reference,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "POST",
      url: `${this.baseUrl}/transfer`,
      headers: this.authHeaders(),
      body: JSON.stringify(body),
      timeoutMs: this.timeoutMs,
      correlationId,
      idempotencyKey: input.idempotencyKey,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as PaystackTransferResponse;
      const now = this.clock.now();
      // `POST /transfer` returns the recipient id, never the details, so the
      // beneficiary has to be looked up to keep `Transfer.recipient` honest.
      const recipient = await this.lookupRecipient(input.recipientCode, now);
      if (!recipient) {
        this.logger.warn("transfer recipient could not be resolved; returning a code-only stub", {
          provider: this.id,
          recipientCode: input.recipientCode,
          correlationId,
        });
      }
      const transfer = mapPaystackTransferResponse(response, now, recipient);
      return ok(transfer);
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "initiate transfer response" }));
    }
  }

  async fetchTransfer(id: string): Promise<Result<Transfer, PaymentError>> {
    const correlationId = this.idGenerator.generate();

    this.logger.info("fetching transfer", {
      provider: this.id,
      transferId: id,
      correlationId,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.baseUrl}/transfer/${encodeURIComponent(id)}`,
      headers: this.authHeaders(),
      timeoutMs: this.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as PaystackTransferResponse;
      return ok(mapPaystackTransferResponse(response, this.clock.now()));
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "fetch transfer response" }));
    }
  }

  async listTransfers(query: ListQuery = {}): Promise<Result<Page<Transfer>, PaymentError>> {
    const correlationId = this.idGenerator.generate();
    const params = new URLSearchParams();

    if (query.perPage) params.set("perPage", String(query.perPage));
    if (query.page) params.set("page", String(query.page));
    if (query.from) params.set("from", query.from.toISOString());
    if (query.to) params.set("to", query.to.toISOString());

    const queryStr = params.toString();
    const url = `${this.baseUrl}/transfer${queryStr ? `?${queryStr}` : ""}`;

    this.logger.info("listing transfers", {
      provider: this.id,
      correlationId,
      query: queryStr,
    });

    const result = await this.httpClient.send({
      method: "GET",
      url,
      headers: this.authHeaders(),
      timeoutMs: this.timeoutMs,
      correlationId,
    });

    if (!result.ok) return result;

    try {
      const response = JSON.parse(result.value.body) as PaystackTransferListResponse;
      return ok(mapPaystackTransferListResponse(response, this.clock.now()));
    } catch (e) {
      return err(mapMapperError(e, { provider: this.id, context: "list transfers response" }));
    }
  }

  async health(): Promise<HealthStatus> {
    const start = Date.now();
    try {
      const result = await this.httpClient.send({
        method: "GET",
        url: `${this.baseUrl}/transaction`,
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

  /** Best-effort recipient lookup; a failure must never fail the transfer. */
  private async lookupRecipient(code: string, now: Date): Promise<TransferRecipient | undefined> {
    const result = await this.httpClient.send({
      method: "GET",
      url: `${this.baseUrl}/transferrecipient/${encodeURIComponent(code)}`,
      headers: this.authHeaders(),
      timeoutMs: this.timeoutMs,
    });

    if (!result.ok) return undefined;

    try {
      const response = JSON.parse(result.value.body) as PaystackCreateRecipientResponse;
      if (!response.status) return undefined;
      return mapPaystackRecipient(response.data, now);
    } catch {
      return undefined;
    }
  }

  private authHeaders(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.secretKey}`,
    };
  }
}

export interface PaystackAdapterDeps {
  readonly httpClient: HttpClient;
  readonly logger: Logger;
  readonly clock: Clock;
  readonly eventBus: EventBus;
  readonly idGenerator: IdGenerator;
  readonly webhookVerifier: WebhookVerifier;
}

function getEmail(cr: PaymentRequest["customer"]): string {
  switch (cr.kind) {
    case "inline":
      return cr.customer.email;
    case "new":
      return cr.email;
    case "existing":
      // Unreachable: initialize() rejects existing-customer references first.
      return "";
  }
}

/**
 * Maps the domain's semantic destination kind onto Paystack's country-bound
 * recipient type, failing locally when the pair is not supported.
 */
function resolveRecipientType(input: CreateRecipientInput): string {
  if (input.type === "mobile_money") return "mobile_money";

  const type = PAYSTACK_BANK_TYPES_BY_CURRENCY[input.currency];
  if (!type) {
    throw new ValidationError(
      `Paystack has no bank recipient type for ${input.currency}; pass type: "mobile_money" for a wallet destination, or use one of ${Object.keys(PAYSTACK_BANK_TYPES_BY_CURRENCY).join(", ")}`,
    );
  }
  return type;
}

function assertTransferReference(reference: string): void {
  if (!PAYSTACK_TRANSFER_REFERENCE_RE.test(reference)) {
    throw new ValidationError(
      'Paystack transfer references must be 16-50 characters of lowercase letters, digits, "-" or "_" (for example "payout_2026_10_17_0012")',
    );
  }
}
