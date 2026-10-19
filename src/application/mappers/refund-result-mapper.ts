import type { RefundResult } from "../ports/payment-provider.js";
import type { Refund } from "../../domain/refund/refund.js";
import type { RefundStatus } from "../../domain/refund/refund-status.js";
import type { Metadata } from "../../domain/metadata/metadata.js";
import type { Provider } from "../../domain/provider/provider.js";

/**
 * Maps a provider-neutral `RefundResult` onto the domain `Refund`.
 *
 * This lives in the application layer, not in a provider adapter: every
 * adapter returns `RefundResult`, and the application decides how it becomes
 * a domain entity. (It previously lived in the Paystack mapper, which made
 * the application layer import infrastructure.)
 */
export function mapRefundResultToRefund(
  result: RefundResult,
  providerId: Provider,
  clock: { now(): Date },
): Refund {
  const status = mapDomainRefundStatus(result.status, result.completedAt, clock);
  return {
    id: result.id,
    paymentId: result.paymentId,
    providerId,
    amount: result.amount,
    reason: result.reason,
    status,
    ...(result.providerStatus ? { providerStatus: result.providerStatus } : {}),
    initiatedAt: result.createdAt,
    completedAt: result.completedAt,
    failureReason: result.status === "failed" ? result.reason : undefined,
    metadata: Object.freeze({}) as Metadata,
  };
}

function mapDomainRefundStatus(
  status: string,
  completedAt: Date | undefined,
  clock: { now(): Date },
): RefundStatus {
  switch (status) {
    case "succeeded":
      return { kind: "succeeded", settledAt: completedAt ?? clock.now() };
    case "failed":
      return { kind: "failed", reason: "refund_failed", failedAt: completedAt ?? clock.now() };
    case "pending":
    case "processing":
    default:
      return { kind: "processing" };
  }
}
