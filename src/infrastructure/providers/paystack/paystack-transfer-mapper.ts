import type { BankCode } from "../../../domain/transfer/bank-code.js";
import type { Transfer } from "../../../domain/transfer/transfer.js";
import type { TransferRecipient } from "../../../domain/transfer/transfer-recipient.js";
import type { TransferStatus } from "../../../domain/transfer/transfer-status.js";
import { Currency } from "../../../domain/money/currency.js";
import { Money } from "../../../domain/money/money.js";
import { Provider } from "../../../domain/provider/provider.js";
import { ProviderError } from "../../../errors/provider-error.js";
import type { Metadata } from "../../../domain/metadata/metadata.js";
import type {
  PaystackBank,
  PaystackRecipientData,
  PaystackTransferData,
  PaystackBankListResponse,
  PaystackCreateRecipientResponse,
  PaystackTransferResponse,
  PaystackTransferListResponse,
} from "./paystack-transfer-types.js";
import type { Page } from "../../../application/ports/payment-provider.js";
import { toPaystackDate } from "./paystack-primitives.js";

const PAYSTACK = Provider("paystack");

function emptyMetadata(): Metadata {
  return Object.freeze({}) as Metadata;
}

function assertOk(response: { readonly status: boolean; readonly message: string }): void {
  if (response.status) return;
  throw new ProviderError(response.message, {
    provider: PAYSTACK,
    httpStatus: 422,
    isRetryable: false,
  });
}

function mapPaystackBank(bank: PaystackBank): BankCode {
  return {
    code: bank.code,
    name: bank.name,
    currency: Currency(bank.currency),
  };
}

/** A single page of `GET /bank`. Pagination is driven by the adapter. */
export function mapPaystackBankListResponse(
  response: PaystackBankListResponse,
): ReadonlyArray<BankCode> {
  assertOk(response);
  // Deactivated institutions cannot receive transfers; listing them in a
  // picker produces a recipient the provider will reject.
  return response.data.filter((bank) => bank.active !== false).map(mapPaystackBank);
}

/**
 * A recipient object from `POST /transferrecipient` or
 * `GET /transferrecipient/{code}`.
 */
export function mapPaystackRecipient(
  data: PaystackRecipientData,
  now: Date,
): TransferRecipient {
  return {
    code: data.recipient_code,
    name: data.name,
    accountNumber: data.details.account_number,
    bankCode: data.details.bank_code,
    currency: Currency(data.currency),
    createdAt: toPaystackDate(data.createdAt, data.created_at) ?? now,
    metadata: data.metadata ? Object.freeze({ ...data.metadata }) : emptyMetadata(),
  };
}

export function mapPaystackCreateRecipientResponse(
  response: PaystackCreateRecipientResponse,
  now: Date,
): TransferRecipient {
  assertOk(response);
  return mapPaystackRecipient(response.data, now);
}

/**
 * The transfer id alone, for responses that only carry the recipient id
 * (`POST /transfer`) and where the caller could not provide the recipient it
 * created. The name/account/bank placeholders are documented on
 * `TransferRecipient`.
 */
function stubRecipient(
  recipientId: number | null,
  currency: string,
  now: Date,
): TransferRecipient {
  return {
    code: recipientId === null ? "unknown" : String(recipientId),
    name: "unknown",
    accountNumber: "unknown",
    bankCode: "unknown",
    currency: Currency(currency),
    createdAt: now,
    metadata: emptyMetadata(),
  };
}

/**
 * Resolves the beneficiary of a transfer.
 *
 * Fetch and list responses embed the full recipient object, so the details are
 * always available there. Create returns only an id; the adapter passes the
 * recipient it looked up (or that the caller supplied) as `hint`, and only
 * when that fails is a code-only stub returned rather than inventing values.
 */
export function resolveTransferRecipient(
  value: number | PaystackRecipientData | null | undefined,
  currency: string,
  now: Date,
  hint?: TransferRecipient,
): TransferRecipient {
  if (value !== null && value !== undefined && typeof value === "object") {
    return mapPaystackRecipient(value, now);
  }
  if (hint) return hint;
  return stubRecipient(typeof value === "number" ? value : null, currency, now);
}

function mapPaystackTransferStatus(
  status: string,
  data: PaystackTransferData,
  now: Date,
): TransferStatus {
  const updatedAt = toPaystackDate(data.updatedAt, data.updated_at, data.createdAt, data.created_at);

  switch (status) {
    case "pending":
      return { kind: "pending" };
    // Paystack requires an OTP to be finalized when it reports `otp`; without
    // the flag a caller cannot tell "queued" from "waiting on you".
    case "otp":
      return { kind: "pending", requiresAction: true };
    case "processing":
      return { kind: "processing" };
    case "success":
      return {
        kind: "succeeded",
        settledAt: toPaystackDate(
          data.transferred_at,
          data.updatedAt,
          data.updated_at,
          data.createdAt,
          data.created_at,
        ) ?? now,
      };
    case "failed":
      return {
        kind: "failed",
        reason: data.reason || "transfer_failed",
        failedAt: updatedAt ?? now,
      };
    case "reversed":
      return { kind: "reversed", reversedAt: updatedAt ?? now };
    default:
      return { kind: "pending" };
  }
}

function mapFee(data: PaystackTransferData, currency: Currency): Money | undefined {
  const charged = data.fee_charged;
  // `Money` is minor units; a fractional fee would be a provider-side change
  // rather than something to round away silently.
  if (typeof charged !== "number" || !Number.isInteger(charged) || charged < 0) {
    return undefined;
  }
  return Money({ amount: charged, currency });
}

function mapPaystackTransferToDomain(
  data: PaystackTransferData,
  now: Date,
  recipientHint?: TransferRecipient,
): Transfer {
  const currency = Currency(data.currency);
  const fee = mapFee(data, currency);

  return {
    id: String(data.id),
    providerId: PAYSTACK,
    amount: Money({ amount: data.amount, currency }),
    ...(fee ? { fee } : {}),
    recipient: resolveTransferRecipient(data.recipient, data.currency, now, recipientHint),
    status: mapPaystackTransferStatus(data.status, data, now),
    reference: data.reference,
    reason: data.reason || undefined,
    transferCode: data.transfer_code,
    createdAt: toPaystackDate(data.createdAt, data.created_at) ?? now,
    completedAt: toPaystackDate(data.transferred_at),
    failureReason: data.status === "failed" ? (data.reason || undefined) : undefined,
    metadata: emptyMetadata(),
  };
}

export function mapPaystackTransferResponse(
  response: PaystackTransferResponse,
  now: Date,
  recipientHint?: TransferRecipient,
): Transfer {
  assertOk(response);
  return mapPaystackTransferToDomain(response.data, now, recipientHint);
}

/**
 * `GET /transfer` embeds the recipient object on every row, so no lookup is
 * required to map a page.
 */
export function mapPaystackTransferListResponse(
  response: PaystackTransferListResponse,
  now: Date,
): Page<Transfer> {
  assertOk(response);
  return {
    items: response.data.map((data) => mapPaystackTransferToDomain(data, now)),
    total: response.meta.total,
    page: response.meta.page,
    perPage: response.meta.perPage,
  };
}
