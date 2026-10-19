import type { PaymentError, PaymentErrorOptions } from "../../errors/payment-error.js";
import { ProviderError } from "../../errors/provider-error.js";
import { VerificationError } from "../../errors/verification-error.js";

export interface MapperErrorContext {
  readonly provider: PaymentErrorOptions["provider"];
  /** What was being mapped, e.g. `"verify response"`. */
  readonly context: string;
}

/**
 * Classifies a failure raised while mapping a provider response.
 *
 * Mappers deliberately raise `ProviderError`/`VerificationError` for provider
 * *business* outcomes (a rejected reference, a non-refundable charge). Those
 * already carry the right code, category and HTTP status, and re-wrapping them
 * as a parse failure told consumers a gateway was broken when it had answered
 * correctly. Anything else — a `TypeError`, or a `ValidationError` from a
 * value object rejecting data the provider should not have sent — means the
 * payload did not match its documented shape, and is reported as a parse
 * failure.
 */
export function mapMapperError(e: unknown, options: MapperErrorContext): PaymentError {
  if (e instanceof ProviderError || e instanceof VerificationError) {
    return e;
  }

  return new ProviderError(
    `Failed to parse ${options.context}: ${e instanceof Error ? e.message : String(e)}`,
    {
      provider: options.provider,
      httpStatus: 502,
      isRetryable: false,
    },
  );
}
