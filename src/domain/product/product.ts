import type { Provider } from "../provider/provider.js";
import type { Metadata } from "../metadata/metadata.js";
import type { ProductPrice } from "./product-price.js";
import type { RecurringCadence } from "./recurring-cadence.js";

export type ProductStatus = "active" | "archived";

export interface Product {
  readonly id: string;
  readonly providerId: Provider;
  readonly name: string;
  readonly description?: string;
  readonly price: ProductPrice;
  readonly status: ProductStatus;
  /** Present on recurring products. Immutable once the product exists. */
  readonly billingCycle?: RecurringCadence;
  /** Free period before the first charge, on recurring products only. */
  readonly trialPeriod?: RecurringCadence;
  readonly metadata: Metadata;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly archivedAt?: Date;
}

/** A recurring product becomes a subscription when a checkout completes. */
export function isRecurring(product: Product): boolean {
  return product.billingCycle !== undefined;
}
