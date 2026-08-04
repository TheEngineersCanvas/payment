import { ValidationError } from "../../errors/validation-error.js";

/**
 * ISO 4217 currency code. Branded union of the supported codes with a
 * `(string & {})` catch-all so any valid 3-letter code still type-checks.
 *
 * `Currency` is both a type and a runtime validator — it is NOT an enum.
 * Prefer the constants (`Currency.NGN`) when the code is known at compile
 * time, or the validator (`Currency("NGN")`) for runtime input.
 */
export type Currency =
  | "NGN"
  | "GHS"
  | "ZAR"
  | "KES"
  | "USD"
  | "EUR"
  | "GBP"
  | (string & {});

const ISO_4217_RE = /^[A-Z]{3}$/;

/**
 * Validates and brands a 3-letter ISO 4217 currency code.
 *
 * @throws {ValidationError} if the value is not a 3-letter ISO 4217 code
 */
export function Currency(value: string): Currency {
  if (typeof value !== "string" || !ISO_4217_RE.test(value)) {
    throw new ValidationError(`Invalid currency code "${value}": must be a 3-letter ISO 4217 code`);
  }
  return value as Currency;
}

/** Pre-validated currency constants. Equivalent to `Currency("NGN")` etc. */
export namespace Currency {
  export const NGN: Currency = "NGN";
  export const GHS: Currency = "GHS";
  export const ZAR: Currency = "ZAR";
  export const KES: Currency = "KES";
  export const USD: Currency = "USD";
  export const EUR: Currency = "EUR";
  export const GBP: Currency = "GBP";
}
