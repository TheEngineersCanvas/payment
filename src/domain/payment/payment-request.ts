import type { Money } from "../money/money.js";
import type { PaymentReference } from "../reference/payment-reference.js";
import type { Metadata } from "../metadata/metadata.js";
import type { PaymentChannel } from "./payment-channel.js";
import type { Customer } from "../customer/customer.js";

export type CustomerReference =
  | { readonly kind: "new"; readonly email: string; readonly phone?: string; readonly name?: string }
  | { readonly kind: "existing"; readonly providerCustomerId: string }
  | { readonly kind: "inline"; readonly customer: Customer };

export interface PaymentRequestItem {
  readonly productId: string;
  readonly quantity?: number;
  /** Buyer-chosen amount for a pay-what-you-want (custom) price. */
  readonly amount?: Money;
}

export interface PaymentRequest {
  readonly amount: Money;
  readonly customer: CustomerReference;
  readonly reference: PaymentReference;
  /**
   * Catalog items to charge. When present, a provider that supports catalog
   * checkouts (Bachs) builds the checkout from the cart instead of `amount`,
   * which is what starts a subscription — Bachs requires a recurring catalog
   * product for a recurring checkout. `amount` is ignored on that path.
   */
  readonly products?: ReadonlyArray<PaymentRequestItem>;
  readonly callbackUrl?: string;
  readonly channels?: ReadonlyArray<PaymentChannel>;
  readonly metadata?: Metadata;
  readonly expiresAt?: Date;
  readonly idempotencyKey?: string;
  readonly correlationId?: string;
}
