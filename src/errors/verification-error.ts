import { PaymentError, type PaymentErrorOptions } from "./payment-error.js";
import { ErrorCode, ErrorCategory } from "./error-codes.js";

/**
 * A verification the provider answered but declined: an unknown reference, a
 * transaction that cannot be found through the verify endpoint, or a payload
 * whose state contradicts the request.
 *
 * The provider took the request and made a decision, so this is a 422 rather
 * than a gateway error, and retrying the same call cannot succeed.
 */
export class VerificationError extends PaymentError {
  override readonly code = ErrorCode.VERIFICATION;
  override readonly category = ErrorCategory.VERIFICATION;
  override readonly httpStatus = 422;
  override readonly isRetryable = false;

  constructor(
    message: string,
    options: Omit<PaymentErrorOptions, "httpStatus" | "isRetryable"> = {},
  ) {
    super(message, { ...options, httpStatus: 422, isRetryable: false });
  }
}
