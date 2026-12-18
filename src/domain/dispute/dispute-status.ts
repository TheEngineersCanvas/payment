export type DisputeStatus =
  | { readonly kind: "needs_response" }
  | { readonly kind: "under_review" }
  | { readonly kind: "won"; readonly resolvedAt: Date }
  | { readonly kind: "lost"; readonly resolvedAt: Date }
  | { readonly kind: "closed"; readonly resolvedAt: Date }
  | { readonly kind: "prevented"; readonly resolvedAt: Date }
  /** A status the SDK does not recognise; never treated as terminal. */
  | { readonly kind: "unknown"; readonly providerStatus: string };

export type DisputeStatusKind = DisputeStatus["kind"];

export function isFinalDisputeStatus(status: DisputeStatus): boolean {
  return (
    status.kind === "won" ||
    status.kind === "lost" ||
    status.kind === "closed" ||
    status.kind === "prevented"
  );
}
