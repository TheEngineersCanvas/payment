export type SubscriptionStatus =
  | { readonly kind: "trialing"; readonly trialEnd: Date }
  | { readonly kind: "active" }
  | { readonly kind: "pastDue" }
  | { readonly kind: "unpaid" }
  | { readonly kind: "canceled"; readonly canceledAt: Date }
  | { readonly kind: "paused" };

export type SubscriptionStatusKind = SubscriptionStatus["kind"];

/** Cancellation is terminal; everything else can still transition. */
export function isFinalSubscriptionStatus(status: SubscriptionStatus): boolean {
  return status.kind === "canceled";
}

/** Whether the subscription currently grants access (trialing included). */
export function isSubscriptionActive(status: SubscriptionStatus): boolean {
  return status.kind === "active" || status.kind === "trialing";
}

/** Whether the subscription is in payment recovery and needs attention. */
export function isSubscriptionDelinquent(status: SubscriptionStatus): boolean {
  return status.kind === "pastDue" || status.kind === "unpaid";
}
