import { Money } from "../../../domain/money/money.js";
import type { Currency } from "../../../domain/money/currency.js";
import { ValidationError } from "../../../errors/validation-error.js";

/**
 * Bachs quotes every amount as a decimal string in major units ("29.00"),
 * never in minor units. This module is the only place allowed to convert
 * between the two representations.
 *
 * Conversion uses string/BigInt arithmetic on purpose: `0.29 * 100` is
 * `28.999999999999996` in IEEE-754, which would silently corrupt amounts.
 */

/**
 * Bachs asks for every amount as a decimal string, and its own storage is
 * two-decimal for **every** fiat currency it supports — verified against the
 * sandbox on 2026-10-19: sending `"1234.56"` to XOF, XAF and USD is echoed back
 * as `"1234.56"`, and `"1000"` comes back as `"1000.00"`.
 *
 * That contradicts ISO 4217, which lists XOF and XAF as zero-decimal. Bachs'
 * behaviour is the contract this converter follows, so the set is empty: there
 * is no zero-decimal currency on this provider. Do not reintroduce XOF/XAF
 * here without re-running `scripts/probe-bachs-xof.ts` — treating them as
 * zero-decimal sent every amount at 1/100 of its value.
 */
const ZERO_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set([]);

/**
 * Currencies with three decimal places (the ISO 4217 "three-decimal" set).
 * Bachs cannot represent them, and treating them as two-decimal would send an
 * amount ten times too small, so they are rejected instead.
 */
const THREE_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set([
  "BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND",
]);

const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

/**
 * Number of decimal places Bachs uses for a currency.
 *
 * @throws {ValidationError} for a currency the two-decimal/zero-decimal model
 * cannot represent losslessly.
 */
export function currencyExponent(currency: Currency): number {
  if (THREE_DECIMAL_CURRENCIES.has(currency)) {
    throw new ValidationError(
      `Bachs amounts are two-decimal; ${currency} needs three decimal places and cannot be represented`,
    );
  }
  return ZERO_DECIMAL_CURRENCIES.has(currency) ? 0 : 2;
}

/**
 * Money (minor units) to a Bachs decimal string.
 *
 * `Money({ amount: 2900, currency: "USD" })` becomes `"29.00"`.
 */
export function toBachsAmount(money: Money): string {
  const exponent = currencyExponent(money.currency);
  const minor = String(money.amount);

  if (exponent === 0) return minor;

  const padded = minor.padStart(exponent + 1, "0");
  return `${padded.slice(0, -exponent)}.${padded.slice(-exponent)}`;
}

/**
 * A Bachs decimal string to Money (minor units).
 *
 * `"29.00"` with USD becomes `Money({ amount: 2900, currency: "USD" })`.
 *
 * @throws {ValidationError} when the value is malformed, carries more
 * precision than the currency allows, or exceeds the safe integer range.
 */
export function fromBachsAmount(value: string, currency: Currency): Money {
  const match = DECIMAL_RE.exec(value);
  if (!match) {
    throw new ValidationError(`Invalid amount from Bachs: "${value}"`);
  }

  const exponent = currencyExponent(currency);
  const whole = match[1] ?? "0";
  const fraction = match[2] ?? "";

  // Extra digits are tolerated only when they are trailing zeros: a provider
  // padding "500" to "500.00" for a zero-decimal currency is harmless, while
  // "1.5" XOF is a value we cannot represent and must not silently round.
  const significantFraction = fraction.slice(0, exponent);
  const surplus = fraction.slice(exponent);
  if (surplus.length > 0 && !/^0+$/.test(surplus)) {
    throw new ValidationError(
      `Amount "${value}" carries more precision than ${currency} allows`,
    );
  }

  const fractionPadded = significantFraction.padEnd(exponent, "0");
  const scaled =
    BigInt(whole) * 10n ** BigInt(exponent) +
    (fractionPadded.length > 0 ? BigInt(fractionPadded) : 0n);

  if (scaled > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new ValidationError(`Amount "${value}" exceeds the maximum supported value`);
  }

  return Money({ amount: Number(scaled), currency });
}
