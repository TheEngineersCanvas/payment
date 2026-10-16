import { PaymentError, type PaymentErrorOptions } from "./payment-error.js";
import { ErrorCode, ErrorCategory } from "./error-codes.js";

/**
 * The configured provider does not implement the requested capability.
 *
 * Not retryable: repeating the call against the same provider can never
 * succeed. Configure a provider that implements the capability (Bachs
 * implements subscriptions, products, customers, and portal sessions).
 */
export class UnsupportedProviderError extends PaymentError {
  readonly code: ErrorCode = ErrorCode.UNSUPPORTED;
  override readonly category = ErrorCategory.UNSUPPORTED;

  constructor(message: string, options: PaymentErrorOptions = {}) {
    super(message, { ...options, httpStatus: options.httpStatus ?? 501, isRetryable: false });
  }
}
