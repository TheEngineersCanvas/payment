import type { Currency } from "../money/currency.js";
import type { Money } from "../money/money.js";

export type PriceType = "fixed" | "free" | "custom";

/**
 * A per-currency price. Bachs only charges a currency option when adaptive
 * pricing is enabled on the account, so these are intent, not a guarantee.
 */
export interface CurrencyPriceOption {
  readonly currency: Currency;
  readonly amount?: Money;
  readonly minimumAmount?: Money;
  readonly maximumAmount?: Money;
}

export interface ProductPrice {
  readonly priceType: PriceType;
  /** The catalog currency. */
  readonly currency: Currency;
  /** Fixed price. Absent for `free` and `custom` prices. */
  readonly amount?: Money;
  /** Suggested amount for a `custom` (pay-what-you-want) price. */
  readonly presetAmount?: Money;
  readonly minimumAmount?: Money;
  readonly maximumAmount?: Money;
  /** Local-currency prices. The primary currency never appears here. */
  readonly currencyOptions: ReadonlyArray<CurrencyPriceOption>;
}
