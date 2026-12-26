import { Money } from "../../../domain/money/money.js";
import { Currency } from "../../../domain/money/currency.js";
import type { Dispute } from "../../../domain/dispute/dispute.js";
import type { DisputeStatus } from "../../../domain/dispute/dispute-status.js";
import type { Payment } from "../../../domain/payment/payment.js";
import type { PaymentChannel } from "../../../domain/payment/payment-channel.js";
import type { PaymentRequest } from "../../../domain/payment/payment-request.js";
import type { PaymentStatus } from "../../../domain/payment/payment-status.js";
import type { Customer } from "../../../domain/customer/customer.js";
import { PaymentReference } from "../../../domain/reference/payment-reference.js";
import { Provider } from "../../../domain/provider/provider.js";
import type { RefundStatus } from "../../../domain/refund/refund-status.js";
import type { RefundWebhook } from "../../../domain/refund/refund-webhook.js";
import type { Transfer } from "../../../domain/transfer/transfer.js";
import type { TransferStatus } from "../../../domain/transfer/transfer-status.js";
import type { TransferRecipient } from "../../../domain/transfer/transfer-recipient.js";
import type { BankCode } from "../../../domain/transfer/bank-code.js";
import type { WebhookEvent } from "../../../domain/webhook/webhook-event.js";
import type { CreateRecipientInput, Page, RefundResult } from "../../../application/ports/payment-provider.js";
import type {
  BachsBankListResponse,
  BachsPaymentMethodInfo,
  BachsChargeStatusResponse,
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
import { emptyMetadata, mapBachsMetadata, toBachsDate } from "./bachs-primitives.js";

const BACHS: Provider = Provider("bachs");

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
 * Bachs reports corridors (`USD_CARD`, `MOMO_GHS`, `NGN_BANK_TRANSFER`,
 * `NGN_OPAY`). Card charges report plain `CARD`. Unknown corridors stay
 * undefined rather than guessing.
 */
export function mapBachsChannel(
  method: string | BachsPaymentMethodInfo | null | undefined,
): PaymentChannel | undefined {
  // Retrieve sends a corridor string, list items send `{ type }`, and a future
  // shape must degrade to "unknown channel" rather than throw.
  const raw = typeof method === "string" ? method : method?.type;
  if (typeof raw !== "string" || raw.length === 0) return undefined;
  const value = raw.toUpperCase();
  if (value === "OPAY" || value.endsWith("_OPAY")) return "opay";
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
  const createdAt = toBachsDate(payment.created_at) ?? new Date();
  const updatedAt = toBachsDate(payment.updated_at) ?? createdAt;
  const completedAt = toBachsDate(payment.completed_at);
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
    metadata: mapBachsMetadata(payment.meta),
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
  const createdAt = toBachsDate(response.created_at) ?? now;

  return {
    id: response.checkout_id,
    providerId: BACHS,
    reference: request.reference,
    // A catalog checkout is priced by Bachs; the total arrives with the
    // payment (verify/fetch/webhook) rather than from the request.
    ...(request.amount ? { amount: request.amount } : {}),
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
  const createdAt = toBachsDate(session.created_at) ?? new Date();
  const updatedAt = toBachsDate(session.updated_at) ?? createdAt;
  const completedAt = toBachsDate(session.completed_at);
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
    metadata: mapBachsMetadata(session.metadata),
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
  const completedAt = toBachsDate(item.completed_at);
  const createdAt = toBachsDate(item.transaction_date) ?? completedAt ?? new Date();
  const updatedAt = completedAt ?? createdAt;
  const id = item.id ?? item.reference ?? "unknown";
  const status = mapBachsPaymentStatus(item.status, { updatedAt, completedAt });

  return {
    id,
    providerId: BACHS,
    reference: PaymentReference(item.reference ?? id),
    amount,
    ...(item.fee ? mapFee({ amount: item.fee, currency: item.currency }, amount) : {}),
    ...mapSettlementAmount(item),
    status,
    channel: mapBachsChannel(item.payment_method),
    customer: {
      id: "unknown",
      email: item.customer_email,
      name: item.customer_name,
    },
    attempts: Object.freeze([]),
    metadata: mapBachsMetadata(item.meta),
    createdAt,
    updatedAt,
    paidAt: status.kind === "success" ? status.paidAt : undefined,
    failureReason: status.kind === "failed" ? status.reason : undefined,
  };
}

/**
 * The settlement figure is a list-item field only; Bachs' single-payment
 * endpoint does not publish it, so it stays optional on `Payment`.
 */
function mapSettlementAmount(item: BachsPaymentListItemResponse): {
  readonly settlementAmount?: Money;
} {
  const value = item.settlement_amount;
  const currency = item.settlement_currency;
  if (!value || !currency) return {};
  try {
    return { settlementAmount: fromBachsAmount(value, Currency(currency)) };
  } catch {
    // A crypto settlement currency cannot be represented; the payment is
    // still valid without its settlement figure.
    return {};
  }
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
    createdAt: toBachsDate(refund.created_at) ?? new Date(),
    completedAt: toBachsDate(refund.completed_at),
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
  now: Date = new Date(),
): Transfer {
  const currency = payout.currency as Currency;
  const amount = fromBachsAmount(payout.amount, currency);
  const createdAt = toBachsDate(payout.created_at) ?? now;
  const completedAt = toBachsDate(payout.completed_at);
  const status = mapBachsPayoutStatus(payout.status, payout.failure_reason, completedAt, createdAt);
  // `fee` and `total_debited` are denominated in `source_currency`, which
  // differs from `currency` on every cross-currency payout.
  const sourceCurrency = (payout.source_currency ?? undefined) as Currency | undefined;
  const fee = mapSecondaryAmount(payout.fee, sourceCurrency);
  const totalDebited = mapSecondaryAmount(payout.total_debited, sourceCurrency);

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
    ...(fee ? { fee } : {}),
    ...(totalDebited ? { totalDebited } : {}),
    ...(sourceCurrency ? { sourceCurrency } : {}),
    createdAt,
    completedAt,
    failureReason: status.kind === "failed" ? status.reason : undefined,
    metadata: emptyMetadata(),
  };
}

/** Maps a debit-side figure, which Bachs reports in the payout's source currency. */
function mapSecondaryAmount(
  value: string | null | undefined,
  currency: Currency | undefined,
): Money | undefined {
  if (!value || !currency) return undefined;
  try {
    return fromBachsAmount(value, currency);
  } catch {
    return undefined;
  }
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
  options: { readonly page: number; readonly perPage: number; readonly now: Date },
): Page<Transfer> {
  return {
    items: response.items.map((payout) => mapBachsPayoutResponse(payout, "unknown", options.now)),
    total: response.total,
    page: options.page,
    perPage: options.perPage,
    nextCursor: null,
  };
}

/**
 * The settlement side of a charge, which is the currency a partial refund is
 * sized in. `GET /v1/payments/charges/{charge_id}` is the only endpoint that
 * publishes it alongside the charge currency.
 */
export function mapBachsChargeSettlement(
  charge: BachsChargeStatusResponse,
): { readonly settlementCurrency: Currency; readonly chargeCurrency?: Currency } | undefined {
  const settlement = charge.settlement_currency;
  if (!settlement) return undefined;
  try {
    return {
      settlementCurrency: Currency(settlement),
      chargeCurrency: charge.currency ? Currency(charge.currency) : undefined,
    };
  } catch {
    // A crypto settlement currency (`USDT_TRC20`) is not representable; the
    // caller falls back to the charge currency and the refund keeps working.
    return undefined;
  }
}

/**
 * A payout destination to the transfer domain's recipient.
 *
 * New destinations start in `pending_review` and are not payable until
 * approved; `status` carries that state so callers can wait for approval
 * instead of discovering it when a payout is rejected.
 */
export function mapBachsDestinationResponse(
  destination: BachsPayoutDestinationResponse,
  input: CreateRecipientInput,
  now: Date,
): TransferRecipient {
  return {
    code: destination.id,
    name: destination.account_name ?? destination.name ?? input.name,
    accountNumber: destination.account_number ?? input.accountNumber,
    bankCode: destination.bank_code ?? input.bankCode,
    // Prefer what the provider stored: it normalises and may reject values.
    currency: destination.currency ? Currency(destination.currency) : input.currency,
    status: destination.status,
    createdAt: toBachsDate(destination.created_at) ?? now,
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
    case "dispute.won":
      return "dispute.won";
    case "dispute.lost":
      return "dispute.lost";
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

function webhookString(
  data: Readonly<Record<string, unknown>>,
  key: string,
): string | undefined {
  const value = data[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function mapWebhookMoney(
  value: string | undefined,
  currency: string | undefined,
): Money | undefined {
  if (!value || !currency) return undefined;
  try {
    return fromBachsAmount(value, Currency(currency));
  } catch {
    return undefined;
  }
}

function mapBachsWebhookRefundStatus(
  rawStatus: string | undefined,
  eventType: string,
  terminalAt: Date,
): { readonly status: RefundStatus; readonly providerStatus?: string } {
  const status = rawStatus?.toLowerCase();
  switch (status) {
    case "success":
      return { status: { kind: "succeeded", settledAt: terminalAt } };
    case "failed":
      return {
        status: { kind: "failed", reason: "refund_failed", failedAt: terminalAt },
      };
    case "processing":
      return { status: { kind: "processing" } };
    case undefined:
      if (eventType === "refund.paid") {
        return { status: { kind: "succeeded", settledAt: terminalAt } };
      }
      if (eventType === "refund.failed") {
        return {
          status: { kind: "failed", reason: "refund_failed", failedAt: terminalAt },
        };
      }
      return { status: { kind: "processing" } };
    default:
      return { status: { kind: "processing" }, providerStatus: rawStatus };
  }
}

/**
 * Maps a refund webhook's `data` without guessing the currency. Bachs omits
 * currency and lifetime timestamps from refund webhooks, so `amount` appears
 * only when an explicit currency is present in the payload.
 */
export function mapBachsRefundWebhook(
  data: Readonly<Record<string, unknown>>,
  eventType: string,
  eventCreatedAt: Date,
): RefundWebhook | undefined {
  const id = webhookString(data, "refund_id");
  const paymentId = webhookString(data, "charge_id");
  if (!id || !paymentId) return undefined;

  const explicitCompletedAt = toBachsDate(webhookString(data, "completed_at"));
  const terminalAt = explicitCompletedAt ?? eventCreatedAt;
  const { status, providerStatus } = mapBachsWebhookRefundStatus(
    webhookString(data, "status"),
    eventType,
    terminalAt,
  );
  const terminal = status.kind === "succeeded" || status.kind === "failed";
  const completedAt = terminal ? terminalAt : explicitCompletedAt;
  const reference = webhookString(data, "reference");
  const amount = mapWebhookMoney(
    webhookString(data, "requested_amount"),
    webhookString(data, "currency"),
  );

  return {
    id,
    paymentId,
    providerId: BACHS,
    status,
    ...(providerStatus ? { providerStatus } : {}),
    reason: webhookString(data, "reason") ?? "",
    ...(reference ? { reference } : {}),
    ...(amount ? { amount } : {}),
    ...(completedAt ? { completedAt } : {}),
  };
}

function mapBachsWebhookDisputeStatus(
  rawStatus: string | undefined,
  eventType: string,
  resolvedAt: Date,
): DisputeStatus {
  const status =
    rawStatus?.toLowerCase() ??
    (eventType === "dispute.won" ? "won" : eventType === "dispute.lost" ? "lost" : undefined);

  switch (status) {
    case "needs_response":
      return { kind: "needs_response" };
    case "under_review":
      return { kind: "under_review" };
    case "won":
      return { kind: "won", resolvedAt };
    case "lost":
      return { kind: "lost", resolvedAt };
    case "closed":
      return { kind: "closed", resolvedAt };
    case "prevented":
      return { kind: "prevented", resolvedAt };
    default:
      return { kind: "unknown", providerStatus: rawStatus ?? "unknown" };
  }
}

/** Maps a dispute webhook's `data`; invalid core fields omit the typed view. */
export function mapBachsDisputeWebhook(
  data: Readonly<Record<string, unknown>>,
  eventType: string,
  eventCreatedAt: Date,
): Dispute | undefined {
  const id = webhookString(data, "dispute_id");
  const amountValue = webhookString(data, "amount");
  const currency = webhookString(data, "currency");
  const inquiry = data["inquiry"];
  if (!id || !amountValue || !currency || typeof inquiry !== "boolean") return undefined;

  const amount = mapWebhookMoney(amountValue, currency);
  if (!amount) return undefined;

  const createdAt = toBachsDate(webhookString(data, "created_at")) ?? eventCreatedAt;
  const updatedAt = toBachsDate(webhookString(data, "updated_at")) ?? eventCreatedAt;
  const status = mapBachsWebhookDisputeStatus(
    webhookString(data, "status"),
    eventType,
    updatedAt,
  );
  const paymentId = webhookString(data, "charge_id");
  const reason = webhookString(data, "reason");
  const responseDeadlineAt = toBachsDate(webhookString(data, "response_deadline_at"));

  return {
    id,
    ...(paymentId ? { paymentId } : {}),
    providerId: BACHS,
    amount,
    status,
    ...(reason ? { reason } : {}),
    inquiry,
    ...(responseDeadlineAt ? { responseDeadlineAt } : {}),
    createdAt,
    updatedAt,
  };
}

function isBachsRefundEvent(eventType: string): boolean {
  return (
    eventType === "refund.created" ||
    eventType === "refund.paid" ||
    eventType === "refund.failed"
  );
}

function isBachsDisputeEvent(eventType: string): boolean {
  return (
    eventType === "dispute.created" ||
    eventType === "dispute.updated" ||
    eventType === "dispute.won" ||
    eventType === "dispute.lost"
  );
}

export function mapBachsWebhookEvent(envelope: BachsWebhookEnvelope, receivedAt: Date): WebhookEvent {
  const payload = envelope.data ?? {};
  const createdAt = toBachsDate(envelope.created_at) ?? receivedAt;
  const refund = isBachsRefundEvent(envelope.type)
    ? mapBachsRefundWebhook(payload, envelope.type, createdAt)
    : undefined;
  const dispute = isBachsDisputeEvent(envelope.type)
    ? mapBachsDisputeWebhook(payload, envelope.type, createdAt)
    : undefined;

  return {
    id: envelope.id,
    provider: BACHS,
    type: normalizeBachsWebhookType(envelope.type),
    originalType: envelope.type,
    createdAt,
    receivedAt,
    payload,
    ...(refund ? { refund } : {}),
    ...(dispute ? { dispute } : {}),
    raw: envelope as unknown as Readonly<Record<string, unknown>>,
  };
}
