export type TransferStatus =
  | {
      readonly kind: "pending";
      /**
       * Set when the provider reports that merchant action is required before
       * the transfer can complete (Paystack's `otp` state). Without it,
       * "queued" and "waiting on you" are indistinguishable.
       */
      readonly requiresAction?: boolean;
    }
  | { readonly kind: "processing" }
  | { readonly kind: "succeeded"; readonly settledAt: Date }
  | { readonly kind: "failed"; readonly reason: string; readonly failedAt: Date }
  | { readonly kind: "reversed"; readonly reversedAt: Date };

export type TransferStatusKind = TransferStatus["kind"];

export function isFinalTransferStatus(status: TransferStatus): boolean {
  return status.kind === "succeeded" || status.kind === "failed" || status.kind === "reversed";
}
