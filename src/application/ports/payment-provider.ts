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
  readonly amount?: number;
  readonly reason: string;
  readonly reference: string;
  readonly idempotencyKey?: string;
  readonly correlationId?: string;
}

export interface CreateRecipientInput {
  readonly name: string;
  readonly accountNumber: string;
  readonly bankCode: string;
  readonly currency: Currency;
  readonly metadata?: Metadata;
}

export interface InitiateTransferInput {
  readonly amount: Money;
  readonly recipientCode: string;
  readonly reference: string;
  readonly reason?: string;
  readonly currency: Currency;
  readonly correlationId?: string;
  readonly idempotencyKey?: string;
  readonly metadata?: Metadata;
}

export interface RefundResult {
  readonly id: string;
  readonly paymentId: string;
  readonly amount: Money;
  readonly status: "pending" | "processing" | "succeeded" | "failed";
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
  parseWebhook(
    headers: Readonly<Record<string, string>>,
    rawBody: string,
  ): Promise<Result<WebhookEvent, WebhookValidationError>>;
  fetchRefund?(refundId: string): Promise<Result<RefundResult, PaymentError>>;
  health(): Promise<HealthStatus>;

  listBankCodes(input: { currency: Currency }): Promise<Result<ReadonlyArray<BankCode>, PaymentError>>;
  resolveAccount(input: { accountNumber: string; bankCode: string; currency: Currency }): Promise<Result<ResolveAccountResult, PaymentError>>;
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
