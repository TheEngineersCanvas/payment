import { Money } from "../../../domain/money/money.js";
import type { Currency } from "../../../domain/money/currency.js";
import type { Metadata } from "../../../domain/metadata/metadata.js";
import type { Payment } from "../../../domain/payment/payment.js";
import type { PaymentChannel } from "../../../domain/payment/payment-channel.js";
import type { PaymentRequest } from "../../../domain/payment/payment-request.js";
import type { PaymentStatus } from "../../../domain/payment/payment-status.js";
import type { Customer } from "../../../domain/customer/customer.js";
import { PaymentReference } from "../../../domain/reference/payment-reference.js";
import { Provider } from "../../../domain/provider/provider.js";
import type { Transfer } from "../../../domain/transfer/transfer.js";
import type { TransferStatus } from "../../../domain/transfer/transfer-status.js";
import type { TransferRecipient } from "../../../domain/transfer/transfer-recipient.js";
import type { BankCode } from "../../../domain/transfer/bank-code.js";
import type { WebhookEvent } from "../../../domain/webhook/webhook-event.js";
import type { CreateRecipientInput, Page, RefundResult } from "../../../application/ports/payment-provider.js";
import type {
  BachsBankListResponse,
  BachsCreateCheckoutSessionResponse,
  BachsCheckoutSessionResponse,
  BachsFeeInfo,
  BachsPaymentCustomer,
  BachsPaymentListItemResponse,
  BachsPaymentListResponse,
  BachsPaymentResponse,
  BachsPayoutDestinationResponse,
  BachsPayoutListResponse,
  BachsPayoutResponse,
  BachsRefundResponse,
  BachsWebhookEnvelope,
} from "./bachs-types.js";
import { fromBachsAmount } from "./bachs-money.js";

const BACHS: Provider = Provider("bachs");

/**
 * Bachs timestamps are ISO 8601 UTC and may carry microsecond precision
 * (`2026-02-22T16:20:00.123456+00:00`). `Date` ignores the surplus digits,
 * but an unparseable value must never crash a mapping.
 */
function toDate(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function emptyMetadata(): Metadata {
  return Object.freeze({}) as Metadata;
}

/**
 * Bachs metadata is untyped. The domain only carries primitives, so nested
 * values are dropped rather than stringified — silently lossy either way,
 * but this keeps the domain type honest and the payload small.
 */
function mapMetadata(raw: unknown): Metadata {
  if (!raw || typeof raw !== "object") return emptyMetadata();
  const mapped: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      mapped[key] = value;
    }
  }
  return Object.freeze(mapped);
}

/**
 * Bachs payment status to the domain state machine.
 *
 * An unrecognised status maps to `pending` on purpose: Bachs adds fields and
 * values without notice, and a fail-safe state must neither fulfil an order
 * (`success`) nor write one off (`failed`).
 */
export function mapBachsPaymentStatus(
  status: string,
  context: {
    readonly message?: string | null;
    readonly updatedAt: Date;
    readonly completedAt?: Date;
    readonly refunds?: ReadonlyArray<string> | null;
  },
): PaymentStatus {
  switch (status) {
    case "created":
      return { kind: "initialized" };
    case "processing":
    case "underpaid":
      return { kind: "pending" };
    case "succeeded":
    case "accepted":
    case "overpaid":
      return { kind: "success", paidAt: context.completedAt ?? context.updatedAt };
    case "failed":
      return {
        kind: "failed",
        reason: context.message ?? "payment_failed",
        failedAt: context.completedAt ?? context.updatedAt,
      };
    case "expired":
    case "cancelled":
      return { kind: "abandoned" };
    case "refunded":
    case "partially_refunded":
    case "auto_refunded":
      return {
        kind: "refunded",
        refundedAt: context.completedAt ?? context.updatedAt,
        refundId: context.refunds?.[0] ?? "unknown",
      };
    default:
      return { kind: "pending" };
  }
}

/**
 * Bachs reports corridors (`USD_CARD`, `MOMO_GHS`, `NGN_BANK_TRANSFER`).
 * Card charges report plain `CARD`. Unknown corridors stay undefined rather
 * than guessing.
 */
export function mapBachsChannel(method: string | null | undefined): PaymentChannel | undefined {
  if (!method) return undefined;
  const value = method.toUpperCase();
  if (value === "CARD" || value.endsWith("_CARD")) return "card";
  if (value === "BANK" || value === "BANK_TRANSFER" || value.endsWith("_BANK_TRANSFER")) {
    return "bank_transfer";
  }
  if (value === "MOBILE_MONEY" || value.startsWith("MOMO")) return "mobile_money";
  if (value === "CRYPTO" || value.startsWith("CRYPTO")) return "crypto";
  return undefined;
}

/**
 * Fees arrive in Bachs' own currency field. A fee expressed in a currency the
 * domain cannot represent (crypto) must not fail the whole payment mapping,
 * because the fee is secondary information.
 */
function mapFee(
  fees: BachsFeeInfo | null | undefined,
  amount: Money,
): { readonly fees?: Money; readonly netAmount?: Money } {
  if (!fees?.amount) return {};
  try {
    const fee = fromBachsAmount(fees.amount, fees.currency as Currency);
    if (fee.currency !== amount.currency) return { fees: fee };
    const net = amount.amount - fee.amount;
    return {
      fees: fee,
      netAmount: net >= 0 ? Money({ amount: net, currency: amount.currency }) : undefined,
    };
  } catch {
    return {};
  }
}

function mapPaymentCustomer(customer: BachsPaymentCustomer | null | undefined): Customer {
  return {
    // The Bachs payment object does not carry the customer id, only the
    // denormalised name and email.
    id: "unknown",
    email: customer?.email ?? "",
    name: customer?.name ?? undefined,
  };
}

/** `GET /v1/payments/{payment_id}` to the domain. */
export function mapBachsPaymentResponse(payment: BachsPaymentResponse): Payment {
  const currency = payment.currency as Currency;
  const amount = fromBachsAmount(payment.amount, currency);
  const createdAt = toDate(payment.created_at) ?? new Date();
  const updatedAt = toDate(payment.updated_at) ?? createdAt;
  const completedAt = toDate(payment.completed_at);
  const status = mapBachsPaymentStatus(payment.status, {
    message: payment.message,
    updatedAt,
    completedAt,
    refunds: payment.refunds,
  });

  return {
    id: payment.payment_id,
    providerId: BACHS,
    reference: PaymentReference(payment.reference ?? payment.payment_id),
    amount,
    ...mapFee(payment.fees, amount),
    status,
    customer: mapPaymentCustomer(payment.customer),
    channel: mapBachsChannel(payment.payment_method),
    attempts: Object.freeze([]),
    metadata: mapMetadata(payment.meta),
    createdAt,
    updatedAt,
    paidAt: status.kind === "success" ? status.paidAt : undefined,
    failureReason: status.kind === "failed" ? status.reason : undefined,
  };
}

/**
 * The 201 response of `POST /v1/checkout-sessions` to the domain.
 *
 * The returned id is the checkout session id; the payment id only exists once
 * the customer pays. `verify()` accepts either.
 */
export function mapBachsCheckoutSessionCreated(
  response: BachsCreateCheckoutSessionResponse,
  request: PaymentRequest,
  now: Date,
): Payment {
  const createdAt = toDate(response.created_at) ?? now;

  return {
    id: response.checkout_id,
    providerId: BACHS,
    reference: request.reference,
    amount: request.amount,
    status: { kind: "initialized" },
    customer: request.customer.kind === "inline"
      ? request.customer.customer
      : {
          id: "pending",
          email: request.customer.kind === "new" ? request.customer.email : "unknown",
          phone: request.customer.kind === "new" ? request.customer.phone : undefined,
          name: request.customer.kind === "new" ? request.customer.name : undefined,
        },
    authorizationUrl: response.checkout_url,
    attempts: Object.freeze([]),
    metadata: request.metadata ? Object.freeze({ ...request.metadata }) : emptyMetadata(),
    createdAt,
    updatedAt: createdAt,
  };
}

/**
 * `GET /v1/checkout-sessions/{checkout_id}` to the domain.
 *
 * Once a payment exists, the embedded charge is the better source: it carries
 * the charge id that refunds and webhooks use.
 */
export function mapBachsCheckoutSession(session: BachsCheckoutSessionResponse): Payment {
  if (session.charge) {
    return mapBachsPaymentResponse(session.charge);
  }

  const currency = session.currency as Currency;
  const amount = fromBachsAmount(session.amount, currency);
  const createdAt = toDate(session.created_at) ?? new Date();
  const updatedAt = toDate(session.updated_at) ?? createdAt;
  const completedAt = toDate(session.completed_at);
  const paymentFailed = session.payment_status === "failed";
  const status: PaymentStatus = paymentFailed
    ? { kind: "failed", reason: "checkout_failed", failedAt: completedAt ?? updatedAt }
    : session.status === "expired" || session.status === "cancelled"
      ? { kind: "abandoned" }
      : session.status === "completed"
        ? { kind: "success", paidAt: completedAt ?? updatedAt }
        : { kind: "pending" };

  const customer = session.customer;
  const details = session.customer_details;

  return {
    id: session.checkout_id,
    providerId: BACHS,
    reference: PaymentReference(session.reference ?? session.checkout_id),
    amount,
    status,
    customer: {
      id: customer?.id ?? "unknown",
      email: customer?.email ?? details?.email ?? "",
      name: customer?.name ?? details?.name ?? undefined,
    },
    channel: mapBachsChannel(session.payment_method),
    attempts: Object.freeze([]),
    metadata: mapMetadata(session.metadata),
    createdAt,
    updatedAt,
    paidAt: status.kind === "success" ? status.paidAt : undefined,
    failureReason: status.kind === "failed" ? status.reason : undefined,
  };
}

/** An item from `GET /v1/payments` to the domain. */
export function mapBachsPaymentListItem(item: BachsPaymentListItemResponse): Payment {
  const currency = item.currency as Currency;
  const amount = fromBachsAmount(item.amount, currency);
  const completedAt = toDate(item.completed_at);
  const createdAt = toDate(item.transaction_date) ?? completedAt ?? new Date();
  const updatedAt = completedAt ?? createdAt;
  const id = item.id ?? item.reference ?? "unknown";
  const status = mapBachsPaymentStatus(item.status, { updatedAt, completedAt });

  return {
    id,
    providerId: BACHS,
    reference: PaymentReference(item.reference ?? id),
    amount,
    ...(item.fee ? mapFee({ amount: item.fee, currency: item.currency }, amount) : {}),
    status,
    customer: {
      id: "unknown",
      email: item.customer_email,
      name: item.customer_name,
    },
    attempts: Object.freeze([]),
    metadata: mapMetadata(item.meta),
    createdAt,
    updatedAt,
    paidAt: status.kind === "success" ? status.paidAt : undefined,
    failureReason: status.kind === "failed" ? status.reason : undefined,
  };
}

export function mapBachsPaymentListResponse(response: BachsPaymentListResponse): Page<Payment> {
  const pagination = response.pagination;
  const limit = pagination.limit ?? response.items.length;
  const offset = pagination.offset ?? 0;
  return {
    items: response.items.map(mapBachsPaymentListItem),
    total: pagination.total ?? response.items.length,
    page: limit > 0 ? Math.floor(offset / limit) + 1 : 1,
    perPage: limit,
    nextCursor: pagination.next_cursor ?? null,
  };
}

/** Bachs refunds settle asynchronously; status is final only on `success`/`failed`. */
export function mapBachsRefundResponse(refund: BachsRefundResponse, currency: Currency): RefundResult {
  return {
    id: refund.refund_id,
    paymentId: refund.charge_id,
    amount: fromBachsAmount(refund.requested_amount, currency),
    status: mapBachsRefundStatus(refund.status),
    reason: refund.reason ?? "",
    reference: refund.reference,
    createdAt: toDate(refund.created_at) ?? new Date(),
    completedAt: toDate(refund.completed_at),
  };
}

function mapBachsRefundStatus(status: string): RefundResult["status"] {
  switch (status) {
    case "success":
      return "succeeded";
    case "failed":
      return "failed";
    case "processing":
      return "processing";
    default:
      return "processing";
  }
}

/**
 * A Bachs payout is the transfer domain's equivalent: money leaving the
 * balance to a registered destination. The destination details are not
 * expanded on a payout, so the recipient is reconstructed as a stub — callers
 * that need the full recipient should keep the id they created it with.
 */
export function mapBachsPayoutResponse(
  payout: BachsPayoutResponse,
  fallbackRecipientCode: string,
): Transfer {
  const currency = payout.currency as Currency;
  const amount = fromBachsAmount(payout.amount, currency);
  const createdAt = toDate(payout.created_at) ?? new Date();
  const completedAt = toDate(payout.completed_at);
  const status = mapBachsPayoutStatus(payout.status, payout.failure_reason, completedAt, createdAt);

  return {
    id: payout.id,
    providerId: BACHS,
    amount,
    recipient: {
      code: payout.destination ?? fallbackRecipientCode,
      name: "unknown",
      accountNumber: "unknown",
      bankCode: "unknown",
      currency,
      createdAt,
      metadata: emptyMetadata(),
    },
    status,
    reference: payout.reference ?? payout.id,
    transferCode: payout.id,
    createdAt,
    completedAt,
    failureReason: status.kind === "failed" ? status.reason : undefined,
    metadata: emptyMetadata(),
  };
}

function mapBachsPayoutStatus(
  status: string,
  failureReason: string | null | undefined,
  completedAt: Date | undefined,
  createdAt: Date,
): TransferStatus {
  switch (status) {
    case "pending":
      return { kind: "pending" };
    case "processing":
      return { kind: "processing" };
    case "completed":
      return { kind: "succeeded", settledAt: completedAt ?? createdAt };
    case "failed":
      return {
        kind: "failed",
        reason: failureReason ?? "payout_failed",
        failedAt: completedAt ?? createdAt,
      };
    default:
      return { kind: "pending" };
  }
}

export function mapBachsPayoutListResponse(
  response: BachsPayoutListResponse,
  options: { readonly page: number; readonly perPage: number },
): Page<Transfer> {
  return {
    items: response.items.map((payout) => mapBachsPayoutResponse(payout, "unknown")),
    total: response.total,
    page: options.page,
    perPage: options.perPage,
    nextCursor: null,
  };
}

/**
 * A payout destination to the transfer domain's recipient.
 *
 * New destinations start in `pending_review` and are not payable until
 * approved; the domain recipient type has no place to carry that, so it is
 * documented in the Bachs guide instead.
 */
export function mapBachsDestinationResponse(
  destination: BachsPayoutDestinationResponse,
  input: CreateRecipientInput,
): TransferRecipient {
  return {
    code: destination.id,
    name: destination.account_name ?? destination.name ?? input.name,
    accountNumber: destination.account_number ?? input.accountNumber,
    bankCode: destination.bank_code ?? input.bankCode,
    currency: input.currency,
    createdAt: toDate(destination.created_at) ?? new Date(),
    metadata: input.metadata ? Object.freeze({ ...input.metadata }) : emptyMetadata(),
  };
}

export function mapBachsBankListResponse(
  response: BachsBankListResponse,
  currency: Currency,
): ReadonlyArray<BankCode> {
  return Object.freeze(
    response.banks.map((bank) => ({
      code: bank.code,
      name: bank.name,
      currency,
    })),
  );
}

/**
 * Bachs event names are lowercase dotted strings. They normalise onto the
 * same vocabulary the Paystack adapter uses, so application code can listen
 * to one event name regardless of provider.
 */
export function normalizeBachsWebhookType(eventType: string): string {
  switch (eventType) {
    case "collection.succeeded":
      return "payment.succeeded";
    case "collection.failed":
      return "payment.failed";
    case "collection.underpaid":
      return "payment.underpaid";
    case "checkout.completed":
      return "checkout.completed";
    case "checkout.expired":
      return "checkout.expired";
    case "refund.created":
      return "refund.initiated";
    case "refund.paid":
      return "refund.succeeded";
    case "refund.failed":
      return "refund.failed";
    case "payout.created":
      return "transfer.initiated";
    case "payout.paid":
      return "transfer.succeeded";
    case "payout.failed":
      return "transfer.failed";
    case "customer.subscription.created":
      return "subscription.created";
    case "customer.subscription.updated":
      return "subscription.updated";
    case "customer.subscription.deleted":
      return "subscription.canceled";
    case "invoice.created":
      return "invoice.created";
    case "invoice.paid":
      return "invoice.paid";
    case "invoice.payment_failed":
      return "invoice.payment_failed";
    case "customer.created":
      return "customer.created";
    case "customer.updated":
      return "customer.updated";
    case "dispute.created":
      return "dispute.created";
    case "dispute.updated":
      return "dispute.updated";
    case "conversion.completed":
      return "conversion.completed";
    case "conversion.failed":
      return "conversion.failed";
    case "payment_method.saved":
      return "payment_method.saved";
    default:
      return "unknown";
  }
}

export function mapBachsWebhookEvent(envelope: BachsWebhookEnvelope, receivedAt: Date): WebhookEvent {
  return {
    id: envelope.id,
    provider: BACHS,
    type: normalizeBachsWebhookType(envelope.type),
    originalType: envelope.type,
    createdAt: toDate(envelope.created_at) ?? receivedAt,
    receivedAt,
    payload: envelope.data ?? {},
    raw: envelope as unknown as Readonly<Record<string, unknown>>,
  };
}
