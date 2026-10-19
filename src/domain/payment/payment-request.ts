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

/**
 * What to charge. Exactly one of `amount` and `products` — a provider either
 * charges an explicit amount (one-off) or prices a catalog cart, which is how
 * a subscription starts. Passing both is a type error rather than a silently
 * ignored field.
 */
interface PaymentRequestBase {
  readonly customer: CustomerReference;
  readonly reference: PaymentReference;
  readonly callbackUrl?: string;
  readonly channels?: ReadonlyArray<PaymentChannel>;
  readonly metadata?: Metadata;
  readonly expiresAt?: Date;
  readonly idempotencyKey?: string;
  readonly correlationId?: string;
}

export type PaymentRequest =
  | (PaymentRequestBase & {
      readonly amount: Money;
      readonly products?: undefined;
    })
  | (PaymentRequestBase & {
      /**
       * Catalog items to charge. Providers with catalog support build the
       * checkout from the cart; the total is provider-priced and reported once
       * the payment exists.
       */
      readonly products: ReadonlyArray<PaymentRequestItem>;
      readonly amount?: undefined;
    });
