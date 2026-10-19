/**
 * Shared readers for Paystack wire values.
 *
 * Paystack is not internally consistent about casing: transfer and recipient
 * objects use `createdAt`/`updatedAt`, list responses for refunds use
 * `created_at`/`updated_at`, and a few fields (`transferred_at`) stay
 * snake_case everywhere. Readers therefore accept every documented spelling
 * and never produce an `Invalid Date` — `new Date(undefined)` is a silent
 * `Invalid Date` that only explodes later in the consumer's code.
 */

/** First candidate that parses to a valid date, or `undefined`. */
export function toPaystackDate(
  ...candidates: ReadonlyArray<string | null | undefined>
): Date | undefined {
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined || candidate === "") continue;
    const date = new Date(candidate);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return undefined;
}

/**
 * First candidate that is not `null`/`undefined`. Paystack alternates between
 * a bare value and `null` across endpoints for the same field, so a nullish
 * check (rather than a falsy one) is what callers need.
 */
export function firstPaystackValue<T>(
  ...candidates: ReadonlyArray<T | null | undefined>
): T | undefined {
  for (const candidate of candidates) {
    if (candidate !== null && candidate !== undefined) return candidate;
  }
  return undefined;
}
