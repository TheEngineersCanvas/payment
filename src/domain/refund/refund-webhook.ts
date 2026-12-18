import type { Money } from "../money/money.js";
import type { Provider } from "../provider/provider.js";
import type { RefundStatus } from "./refund-status.js";

/**
 * The part of a refund proven by a webhook payload.
 *
 * This is deliberately narrower than `Refund`: some providers omit the refund
 * currency or lifetime timestamps from webhook deliveries. `amount` is present
 * only when the payload carries both an amount and its currency — never guessed
 * from the charge. `providerStatus` carries an unrecognised raw status.
 */
export interface RefundWebhook {
  readonly id: string;
  readonly paymentId: string;
  readonly providerId: Provider;
  readonly status: RefundStatus;
  readonly providerStatus?: string;
  readonly reason: string;
  readonly reference?: string;
  readonly amount?: Money;
  readonly completedAt?: Date;
}
