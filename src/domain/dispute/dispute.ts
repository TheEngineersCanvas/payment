import type { Money } from "../money/money.js";
import type { Provider } from "../provider/provider.js";
import type { DisputeStatus } from "./dispute-status.js";

export interface Dispute {
  readonly id: string;
  readonly paymentId?: string;
  readonly providerId: Provider;
  readonly amount: Money;
  readonly status: DisputeStatus;
  /** The provider's reason code for the dispute, when supplied. */
  readonly reason?: string;
  /** True while the bank is inquiring rather than filing a chargeback. */
  readonly inquiry: boolean;
  /**
   * Deadline snapshot from this event only. It can move earlier without a
   * provider webhook; read the dispute again before relying on it.
   */
  readonly responseDeadlineAt?: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}
