import type { Provider } from "../provider/provider.js";
import type { Metadata } from "../metadata/metadata.js";
import type { Money } from "../money/money.js";
import type { Customer } from "../customer/customer.js";
import type { RecurringCadence } from "../product/recurring-cadence.js";
import type { SubscriptionStatus } from "./subscription-status.js";

export interface Subscription {
  readonly id: string;
  readonly providerId: Provider;
  readonly customer: Customer;
  /** Catalog product this subscription bills. */
  readonly productId?: string;
  readonly productName?: string;
  readonly status: SubscriptionStatus;
  /** Recurring amount, in the subscription currency. */
  readonly amount: Money;
  readonly billingCycle: RecurringCadence;
  readonly quantity: number;
  readonly currentPeriodStart: Date;
  readonly currentPeriodEnd: Date;
  /** When the next invoice is due, if one is scheduled. */
  readonly nextBilledAt?: Date;
  /** True when a cancellation is scheduled for the period end. */
  readonly cancelAtPeriodEnd: boolean;
  readonly canceledAt?: Date;
  readonly createdAt: Date;
  readonly metadata: Metadata;
}
