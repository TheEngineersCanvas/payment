import type { Dispute } from "../dispute/dispute.js";
import type { Provider } from "../provider/provider.js";
import type { RefundWebhook } from "../refund/refund-webhook.js";

export interface WebhookEvent {
  readonly id: string;
  readonly provider: Provider;
  readonly type: string;
  readonly originalType: string;
  readonly createdAt: Date;
  readonly receivedAt: Date;
  /** The provider's verbatim `data` object, unchanged. */
  readonly payload: Readonly<Record<string, unknown>>;
  /** The verified refund view, when the payload contains enough to map safely. */
  readonly refund?: RefundWebhook;
  /** The verified dispute view, when the payload contains enough to map safely. */
  readonly dispute?: Dispute;
  readonly raw: Readonly<Record<string, unknown>>;
}
