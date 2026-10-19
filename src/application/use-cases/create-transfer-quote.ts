import type { PaymentProvider, TransferQuote, TransferQuoteInput } from "../ports/payment-provider.js";
import type { Logger } from "../ports/logger.js";
import { err, type Result } from "../../shared/result/result.js";
import type { PaymentError } from "../../errors/payment-error.js";
import { UnsupportedProviderError } from "../../errors/unsupported-provider-error.js";

export interface CreateTransferQuoteDeps {
  readonly provider: PaymentProvider;
  readonly logger: Logger;
}

/**
 * Locks an exchange rate for a payout delivered in a currency other than the
 * balance currency. Only providers with cross-currency payouts implement the
 * port method; the rest answer `UnsupportedProviderError`.
 */
export async function createTransferQuote(
  deps: CreateTransferQuoteDeps,
  input: TransferQuoteInput,
): Promise<Result<TransferQuote, PaymentError>> {
  deps.logger.info("use-case: createTransferQuote", {
    provider: deps.provider.id,
    fromCurrency: input.fromCurrency,
    toCurrency: input.toCurrency,
  });

  if (!deps.provider.createTransferQuote) {
    return err(
      new UnsupportedProviderError(
        `Provider ${deps.provider.id} does not support cross-currency payout quotes`,
        { provider: deps.provider.id },
      ),
    );
  }

  return deps.provider.createTransferQuote(input);
}
