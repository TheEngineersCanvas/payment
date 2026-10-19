import type { Money } from "../money/money.js";
import type { Currency } from "../money/currency.js";
import type { Provider } from "../provider/provider.js";
import type { Metadata } from "../metadata/metadata.js";
import type { TransferStatus } from "./transfer-status.js";
import type { TransferRecipient } from "./transfer-recipient.js";

export interface Transfer {
  readonly id: string;
  readonly providerId: Provider;
  /**
   * The amount delivered to the destination. On a cross-currency payout this
   * is in the destination currency; `fee` and `totalDebited` are in
   * `sourceCurrency` (see the Bachs payout guide).
   */
  readonly amount: Money;
  readonly recipient: TransferRecipient;
  readonly status: TransferStatus;
  readonly reference: string;
  readonly reason?: string;
  readonly transferCode?: string;
  /** Provider-charged fee, when the provider reports one. */
  readonly fee?: Money;
  /**
   * Gross amount debited from the balance, when the provider reports it.
   * Equals `amount` + `fee` for same-currency payouts only.
   */
  readonly totalDebited?: Money;
  /** Currency the balance was debited in, when the provider reports it. */
  readonly sourceCurrency?: Currency;
  readonly createdAt: Date;
  readonly completedAt?: Date;
  readonly failureReason?: string;
  readonly metadata: Metadata;
}
