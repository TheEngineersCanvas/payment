import type { Provider } from "../../domain/provider/provider.js";
import type { Payment } from "../../domain/payment/payment.js";
import type { PaymentReference } from "../../domain/reference/payment-reference.js";
import type { PaymentRequest } from "../../domain/payment/payment-request.js";
import type { PaymentChannel } from "../../domain/payment/payment-channel.js";
import type { Currency } from "../../domain/money/currency.js";
import type { Money } from "../../domain/money/money.js";
import type { Metadata } from "../../domain/metadata/metadata.js";
import type { WebhookEvent } from "../../domain/webhook/webhook-event.js";
import type { Transfer } from "../../domain/transfer/transfer.js";
import type { TransferRecipient } from "../../domain/transfer/transfer-recipient.js";
import type { BankCode } from "../../domain/transfer/bank-code.js";
import type { Result } from "../../shared/result/result.js";
import type { PaymentError } from "../../errors/payment-error.js";
import type { WebhookValidationError } from "../../errors/webhook-validation-error.js";

export interface ProviderCapabilities {
  readonly supportsAuthorizationUrl: boolean;
  readonly supportsRecurring: boolean;
  readonly supportsPartialRefund: boolean;
  readonly supportsWebhooks: boolean;
  readonly supportsTransfers: boolean;
  /**
   * `true` when the provider documents an `Idempotency-Key` header on write
   * endpoints, so a retried request is deduplicated by the provider itself
   * (Bachs). `false`/absent when dedupe relies on app-owned unique references
   * (Paystack), where a retry can duplicate the effect.
   */
  readonly supportsIdempotencyKey?: boolean;
  readonly maxAmount?: Money;
  readonly supportedCurrencies: ReadonlyArray<Currency>;
  readonly supportedChannels: ReadonlyArray<PaymentChannel>;
  readonly supportedTransferCurrencies: ReadonlyArray<Currency>;
}

export interface ListQuery {
  readonly page?: number;
  readonly perPage?: number;
  /**
   * Opaque cursor from a previous `Page.nextCursor`. Providers that paginate
   * by cursor use it in preference to `page`/`perPage`.
   */
  readonly cursor?: string;
  readonly from?: Date;
  readonly to?: Date;
  readonly status?: string;
  readonly customer?: string;
}

export interface Page<T> {
  readonly items: ReadonlyArray<T>;
  readonly total: number;
  readonly page: number;
  readonly perPage: number;
  /**
   * Opaque cursor for the next page, `null` when there are no more results,
   * `undefined` for providers that do not paginate by cursor.
   */
  readonly nextCursor?: string | null;
}

export interface HealthStatus {
  readonly healthy: boolean;
  readonly latencyMs: number;
  readonly timestamp: Date;
}

export interface RefundRequest {
  readonly paymentId: string;
  /**
   * Partial refund amount. Money carries its currency deliberately: a refund
   * sized in the wrong currency is silently wrong, so adapters validate it
   * against the charge (Bachs sizes partial refunds in the **settlement**
   * currency, which can differ from the charge currency under adaptive
   * pricing).
   */
  readonly amount?: Money;
  readonly reason: string;
  readonly reference: string;
  readonly idempotencyKey?: string;
  readonly correlationId?: string;
}

/**
 * A payout destination.
 *
 * The routing fields beyond `accountNumber`/`bankCode` exist for providers
 * whose destinations are not bank accounts (Bachs mobile-money wallets and
 * international bank accounts). A provider validates what it needs and fails
 * locally when required fields for a destination type are missing.
 */
export interface CreateRecipientInput {
  readonly name: string;
  readonly accountNumber: string;
  readonly bankCode: string;
  readonly currency: Currency;
  /**
   * Destination kind. Only the two kinds the SDK can actually construct are
   * declared: crypto destinations are asset+network pairs
   * (`USDT_TRC20`) which `Currency` deliberately cannot represent (see the
   * Bachs guide), so they are rejected rather than approximated.
   *
   * @default "bank_account"
   */
  readonly type?: "bank_account" | "mobile_money";
  readonly phoneNumber?: string;
  readonly mobileProvider?: string;
  readonly accountName?: string;
  readonly bankName?: string;
  readonly scheme?: string;
  readonly routingNumber?: string;
  readonly sortCode?: string;
  readonly metadata?: Metadata;
}

export interface InitiateTransferInput {
  /**
   * Amount to deliver, in `currency`. Exactly one of `amount` and `quoteId`
   * must be present: a quote fixes both sides of a cross-currency payout, so
   * sending both is rejected locally.
   */
  readonly amount?: Money;
  readonly recipientCode: string;
  readonly reference: string;
  readonly reason?: string;
  readonly currency: Currency;
  /**
   * Quote id for a payout delivered in a currency other than the balance
   * currency (from `transfers.createQuote`). Providers without cross-currency
   * payouts answer `UnsupportedProviderError`.
   */
  readonly quoteId?: string;
  /** Provider-specific reference for account-number-based rails (Paystack: Kenya MPESA). */
  readonly accountReference?: string;
  readonly correlationId?: string;
  readonly idempotencyKey?: string;
  readonly metadata?: Metadata;
}

/** A locked exchange rate for a payout delivered in another currency. */
export interface TransferQuoteInput {
  readonly fromCurrency: Currency;
  readonly toCurrency: Currency;
  /** Amount to convert, in `fromCurrency`. */
  readonly amount: Money;
}

export interface TransferQuote {
  readonly id: string;
  readonly providerId: Provider;
  readonly fromCurrency: Currency;
  readonly toCurrency: Currency;
  readonly fromAmount: Money;
  readonly toAmount: Money;
  readonly exchangeRate: string;
  readonly expiresAt?: Date;
}

export interface RefundResult {
  readonly id: string;
  readonly paymentId: string;
  readonly amount: Money;
  readonly status: "pending" | "processing" | "succeeded" | "failed";
  /**
   * The provider's own status string, when it has one that the four-state
   * union cannot express (for example Paystack's `needs-attention`, which
   * requires merchant action rather than retrying).
   */
  readonly providerStatus?: string;
  readonly reason: string;
  readonly reference: string;
  readonly createdAt: Date;
  readonly completedAt?: Date;
}

export interface PaymentProvider {
  readonly id: Provider;
  readonly capabilities: ProviderCapabilities;

  initialize(req: PaymentRequest): Promise<Result<Payment, PaymentError>>;
  verify(reference: PaymentReference): Promise<Result<Payment, PaymentError>>;
  fetch(id: string): Promise<Result<Payment, PaymentError>>;
  list(query: ListQuery): Promise<Result<Page<Payment>, PaymentError>>;
  refund(input: RefundRequest): Promise<Result<RefundResult, PaymentError>>;
  /**
   * Verifies and maps a webhook delivery. `signature` is an optional fallback
   * for providers whose signature is a single value the caller may have
   * extracted already (Paystack); providers that need several headers
   * (Bachs' timestamp + signature pair) read them from `headers`.
   */
  parseWebhook(
    headers: Readonly<Record<string, string>>,
    rawBody: string,
    signature?: string,
  ): Promise<Result<WebhookEvent, WebhookValidationError>>;
  fetchRefund?(refundId: string): Promise<Result<RefundResult, PaymentError>>;
  /** Providers with cross-currency payouts implement this. */
  createTransferQuote?(input: TransferQuoteInput): Promise<Result<TransferQuote, PaymentError>>;
  health(): Promise<HealthStatus>;

  listBankCodes(input: {
    readonly currency: Currency;
    /**
     * Two-letter ISO country for the bank list. Providers that resolve banks
     * by country need it when the currency alone is ambiguous.
     */
    readonly country?: string;
  }): Promise<Result<ReadonlyArray<BankCode>, PaymentError>>;
  resolveAccount(input: {
    readonly accountNumber: string;
    readonly bankCode: string;
    readonly currency: Currency;
    readonly country?: string;
  }): Promise<Result<ResolveAccountResult, PaymentError>>;
  createRecipient(input: CreateRecipientInput): Promise<Result<TransferRecipient, PaymentError>>;
  initiateTransfer(input: InitiateTransferInput): Promise<Result<Transfer, PaymentError>>;
  fetchTransfer(id: string): Promise<Result<Transfer, PaymentError>>;
  listTransfers(query: ListQuery): Promise<Result<Page<Transfer>, PaymentError>>;
}

export interface ResolveAccountResult {
  readonly accountName: string;
  readonly accountNumber: string;
  /**
   * Provider-internal bank identifier. Optional because not every
   * provider exposes a numeric bank ID.
   */
  readonly bankId?: number;
}
