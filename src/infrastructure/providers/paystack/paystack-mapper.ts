import { createHash } from "node:crypto";
import type { Payment } from "../../../domain/payment/payment.js";
import type { PaymentRequest } from "../../../domain/payment/payment-request.js";
import type { PaymentAttempt } from "../../../domain/payment/payment-attempt.js";
import type { Customer } from "../../../domain/customer/customer.js";
import type { PaymentStatus } from "../../../domain/payment/payment-status.js";
import { Provider } from "../../../domain/provider/provider.js";
import type { Metadata } from "../../../domain/metadata/metadata.js";
import { Money } from "../../../domain/money/money.js";
import { PaymentReference } from "../../../domain/reference/payment-reference.js";
import { VerificationError } from "../../../errors/verification-error.js";
import { ProviderError } from "../../../errors/provider-error.js";
import type {
  PaystackTransactionData,
  PaystackCustomer,
  PaystackAuthorization,
  PaystackInitializeResponse,
  PaystackVerifyResponse,
  PaystackListResponse,
  PaystackWebhookEvent,
  PaystackRefundResponse,
} from "./paystack-types.js";
import type { WebhookEvent } from "../../../domain/webhook/webhook-event.js";
import type { Page, RefundResult } from "../../../application/ports/payment-provider.js";
import { toPaystackDate } from "./paystack-primitives.js";

const PAYSTACK = Provider("paystack");

/**
 * The transaction a payment or a refund belongs to.
 *
 * Paystack returns a **number** on Fetch Refund and List Refunds, but an
 * object on Create Refund. Both are documented, so both must be readable.
 */
function transactionIdOf(
  transaction: number | { readonly id?: number } | null | undefined,
): string | undefined {
  if (transaction === null || transaction === undefined) return undefined;
  if (typeof transaction === "number") return Number.isFinite(transaction) ? String(transaction) : undefined;
  const id = transaction.id;
  return typeof id === "number" && Number.isFinite(id) ? String(id) : undefined;
}

/**
 * Timestamps are required by the domain, so a success/reversal without any
 * usable timestamp is a provider contract violation rather than something to
 * paper over with an epoch date.
 */
function requireTimestamp(candidates: ReadonlyArray<string | null | undefined>, context: string): Date {
  const date = toPaystackDate(...candidates);
  if (!date) {
    throw new ProviderError(`Paystack returned ${context} without a usable timestamp`, {
      provider: PAYSTACK,
      httpStatus: 422,
      isRetryable: false,
    });
  }
  return date;
}

function mapPaystackStatus(status: string, tx: PaystackTransactionData): PaymentStatus {
  switch (status) {
    case "abandoned":
      return { kind: "abandoned" };
    case "success":
      return {
        kind: "success",
        paidAt: requireTimestamp([tx.paid_at, tx.updated_at, tx.created_at], "a successful transaction"),
      };
    case "failed":
      return {
        kind: "failed",
        reason: tx.gateway_response ?? "payment_failed",
        failedAt: requireTimestamp([tx.updated_at, tx.created_at], "a failed transaction"),
      };
    case "pending":
    case "processing":
    case "ongoing":
    case "queued":
      return { kind: "pending" };
    case "reversed":
      return {
        kind: "refunded",
        refundedAt: requireTimestamp([tx.updated_at, tx.created_at], "a reversed transaction"),
        // Paystack exposes no refund id on a reversed transaction.
        refundId: "unknown",
      };
    default:
      return { kind: "pending" };
  }
}

function emptyMetadata(): Metadata {
  return Object.freeze({}) as Metadata;
}

export function mapPaystackCustomer(pc: PaystackCustomer): Customer {
  const name = [pc.first_name, pc.last_name].filter(Boolean).join(" ") || undefined;
  return {
    id: String(pc.id),
    email: pc.email,
    phone: pc.phone,
    name,
    metadata: pc.metadata ? Object.freeze({ ...pc.metadata }) : emptyMetadata(),
  };
}

function mapAuthorization(auth: PaystackAuthorization, tx: PaystackTransactionData): PaymentAttempt {
  return {
    id: auth.authorization_code,
    status: {
      kind: "success",
      paidAt: requireTimestamp(
        [tx.paid_at, tx.updated_at, tx.created_at],
        "an authorization attempt",
      ),
    },
    channel: auth.channel as PaymentAttempt["channel"],
    bin: auth.bin,
    last4: auth.last4,
    bank: auth.bank,
    authorizationCode: auth.authorization_code,
    attemptedAt: requireTimestamp(
      [tx.paid_at, tx.updated_at, tx.created_at],
      "an authorization attempt",
    ),
  };
}

export function mapPaystackTransactionToPayment(tx: PaystackTransactionData): Payment {
  const amount = Money({ amount: tx.amount, currency: tx.currency });
  const status = mapPaystackStatus(tx.status, tx);
  const customer = mapPaystackCustomer(tx.customer);
  const reference = PaymentReference(tx.reference);

  const attempts: PaymentAttempt[] = [];
  if (tx.authorization) {
    attempts.push(mapAuthorization(tx.authorization, tx));
  }

  const fees = tx.fees != null ? Money({ amount: tx.fees, currency: tx.currency }) : undefined;
  // A fee larger than the amount would make `netAmount` negative, which
  // `Money` rejects; the fee is the secondary figure, so drop the derived
  // value rather than failing the whole payment.
  const net = fees && tx.amount - fees.amount >= 0
    ? Money({ amount: tx.amount - fees.amount, currency: tx.currency })
    : undefined;

  return {
    id: String(tx.id),
    providerId: PAYSTACK,
    reference,
    amount,
    fees,
    netAmount: net,
    status,
    customer,
    authorizationUrl: undefined,
    accessCode: undefined,
    channel: tx.channel as Payment["channel"],
    attempts: Object.freeze(attempts),
    metadata: tx.metadata ? Object.freeze({ ...tx.metadata }) : emptyMetadata(),
    createdAt: requireTimestamp([tx.created_at], "a transaction"),
    updatedAt: requireTimestamp([tx.updated_at, tx.created_at], "a transaction"),
    paidAt: tx.paid_at ? toPaystackDate(tx.paid_at) : undefined,
    failureReason: tx.status === "failed" ? tx.gateway_response : undefined,
  };
}

export function mapInitializeResponse(
  response: PaystackInitializeResponse,
  request: PaymentRequest,
): Payment {
  if (!response.status) {
    throw new ProviderError(response.message, {
      provider: PAYSTACK,
      httpStatus: 422,
      isRetryable: false,
    });
  }

  const data = response.data;
  const reference = request.reference;
  const amount = request.amount;

  return {
    providerId: PAYSTACK,
    reference,
    amount,
    status: { kind: "initialized" },
    customer: request.customer.kind === "inline"
      ? request.customer.customer
      : {
          id: "pending",
          email: request.customer.kind === "new" ? request.customer.email : "unknown",
          phone: request.customer.kind === "new" ? request.customer.phone : undefined,
          name: request.customer.kind === "new" ? request.customer.name : undefined,
        },
    authorizationUrl: data.authorization_url,
    accessCode: data.access_code,
    channel: undefined,
    attempts: Object.freeze([]),
    metadata: request.metadata ? Object.freeze({ ...request.metadata }) : emptyMetadata(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

export function mapPaystackResponseToPayment(
  response: PaystackVerifyResponse,
): Payment {
  if (!response.status) {
    // A 200 with `status: false` is a provider-side business rejection (for
    // example an unknown reference), not a transport or parse failure.
    throw new VerificationError(`Paystack verification failed: ${response.message}`, {
      provider: PAYSTACK,
    });
  }
  return mapPaystackTransactionToPayment(response.data);
}

export function mapPaystackListResponse(
  response: PaystackListResponse,
): Page<Payment> {
  if (!response.status) {
    throw new ProviderError(response.message, {
      provider: PAYSTACK,
      httpStatus: 422,
      isRetryable: false,
    });
  }
  return {
    items: response.data.map(mapPaystackTransactionToPayment),
    total: response.meta.total,
    page: response.meta.page,
    perPage: response.meta.perPage,
  };
}

/**
 * A webhook delivery.
 *
 * Paystack delivers no event id in the payload and several event families
 * (`customeridentification.*`, for instance) carry a `data` object with no
 * `id` at all. Dedupe therefore falls back to a content hash of the raw body:
 * identical bytes (a provider retry) keep the same id, distinct payloads do
 * not collide.
 */
export function mapPaystackWebhookEvent(
  webhook: PaystackWebhookEvent,
  rawBody: string,
  receivedAt: Date,
): WebhookEvent {
  const data = webhook.data ?? {};
  const resourceId = typeof data.id === "number" && Number.isFinite(data.id)
    ? String(data.id)
    : undefined;

  return {
    id: resourceId ?? contentHash(rawBody),
    provider: PAYSTACK,
    type: normalizeWebhookType(webhook.event),
    originalType: webhook.event,
    createdAt: toPaystackDate(data.created_at, data.createdAt) ?? receivedAt,
    receivedAt,
    payload: data as unknown as Readonly<Record<string, unknown>>,
    raw: webhook as unknown as Readonly<Record<string, unknown>>,
  };
}

function contentHash(rawBody: string): string {
  return `sha256:${createHash("sha256").update(rawBody, "utf8").digest("hex").slice(0, 32)}`;
}

/**
 * Paystack event names to the provider-agnostic vocabulary. The event list is
 * documented at https://paystack.com/docs/payments/webhooks/ — refunds move
 * through `refund.pending` → `refund.processing` → `refund.processed`, so an
 * unhandled `refund.processing` would misreport an in-flight refund as an
 * unknown payment event.
 */
function normalizeWebhookType(event: string): string {
  switch (event) {
    case "charge.success":
      return "payment.succeeded";
    case "charge.failed":
    case "charge.timeout":
      return "payment.failed";
    case "charge.pending":
    case "charge.ongoing":
      return "payment.pending";
    case "charge.created":
      return "payment.initialized";
    case "refund.processed":
      return "refund.succeeded";
    case "refund.failed":
      return "refund.failed";
    case "refund.pending":
    case "refund.processing":
      return "refund.initiated";
    case "transfer.success":
      return "transfer.succeeded";
    case "transfer.failed":
      return "transfer.failed";
    case "transfer.reversed":
      return "transfer.reversed";
    default:
      return "payment.unknown";
  }
}

export function mapPaystackRefundResponse(
  response: PaystackRefundResponse,
  now: Date,
): RefundResult {
  if (!response.status) {
    throw new ProviderError(response.message, {
      provider: PAYSTACK,
      httpStatus: 422,
      isRetryable: false,
    });
  }

  const data = response.data;
  const paymentId = transactionIdOf(data.transaction);
  const settled = data.status === "processed" || data.status === "success";
  // `needs-attention` is the one documented status the four-state union cannot
  // express (it requires merchant action), so it travels alongside the status.
  const providerStatus = isNeedsAttention(data.status) ? data.status : undefined;

  return {
    id: String(data.id),
    // Only reachable on a response that omits `transaction` entirely, which
    // neither documented refund shape does.
    paymentId: paymentId ?? "unknown",
    amount: Money({ amount: data.amount, currency: data.currency }),
    status: mapRefundStatus(data.status),
    ...(providerStatus ? { providerStatus } : {}),
    reason: data.merchant_note ?? "",
    reference: String(data.id),
    createdAt: toPaystackDate(data.createdAt, data.created_at) ?? now,
    completedAt: settled ? toPaystackDate(data.updatedAt, data.updated_at) : undefined,
  };
}

function isNeedsAttention(status: string): boolean {
  const normalized = status.toLowerCase();
  return normalized === "needs-attention" || normalized === "needs_attention";
}

/**
 * `needs-attention` means the merchant must supply the customer's bank
 * details (see the Retry Refund endpoint); it is not a failure and not
 * progress, so it stays `pending` and the raw value travels in
 * `providerStatus` for callers that act on it.
 */
function mapRefundStatus(status: string): RefundResult["status"] {
  switch (status.toLowerCase()) {
    case "processed":
    case "success":
    case "succeeded":
      return "succeeded";
    case "failed":
    case "cancelled":
      return "failed";
    case "pending":
    case "processing":
    case "needs-attention":
      return "pending";
    default:
      return "pending";
  }
}

// `mapRefundResultToRefund` moved to src/application/mappers/refund-result-mapper.ts:
// the application layer must not import this infrastructure module.
