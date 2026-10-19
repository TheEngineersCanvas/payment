import type { Money } from "../money/money.js";
import type { Provider } from "../provider/provider.js";
import type { PaymentReference } from "../reference/payment-reference.js";
import type { Metadata } from "../metadata/metadata.js";
import type { PaymentStatus } from "./payment-status.js";
import type { PaymentChannel } from "./payment-channel.js";
import type { PaymentAttempt } from "./payment-attempt.js";
import type { Customer } from "../customer/customer.js";

export interface Payment {
  readonly id?: string;
  readonly providerId: Provider;
  readonly reference: PaymentReference;
  /**
   * The amount charged in the charge currency.
   *
   * Absent while a catalog checkout is still open: the provider prices the
   * cart, so the total is only known once the payment exists (from
   * `verify`/`fetch`, a list item, or the webhook payload).
   */
  readonly amount?: Money;
  readonly fees?: Money;
  readonly netAmount?: Money;
  /**
   * The settlement side of the payment, when the provider publishes it (Bachs
   * pays out a converted amount under adaptive pricing). Partial refunds are
   * sized in this currency, not the charge currency.
   */
  readonly settlementAmount?: Money;
  readonly status: PaymentStatus;
  readonly customer: Customer;
  readonly authorizationUrl?: string;
  readonly accessCode?: string;
  readonly channel?: PaymentChannel;
  readonly attempts: ReadonlyArray<PaymentAttempt>;
  readonly metadata: Metadata;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly paidAt?: Date;
  readonly failureReason?: string;
}
