import type { Currency } from "../money/currency.js";
import type { Metadata } from "../metadata/metadata.js";

/**
 * A payout destination.
 *
 * Two providers' semantics are reconciled here:
 *
 * - Paystack exposes bank recipients only (`name`, account, bank, currency).
 * - Bachs exposes bank accounts, mobile-money wallets, and crypto wallets, and
 *   gates a new destination behind a review: it is not payable until approved.
 *   For those providers `status` carries the review state — a freshly created
 *   destination is normally `pending_review` and cannot be paid yet.
 *
 * When a provider response only carries the destination id (Paystack's create
 * response, a Bachs payout that does not echo the destination), the details
 * fields are `"unknown"` and only `code` is trustworthy. Fetch the recipient
 * by code, or keep the object returned by the create call.
 */
export interface TransferRecipient {
  readonly code: string;
  readonly name: string;
  readonly accountNumber: string;
  readonly bankCode: string;
  readonly currency: Currency;
  /** Provider-reported review state, when the provider has one. */
  readonly status?: "pending_review" | "approved" | "rejected";
  readonly createdAt: Date;
  readonly metadata: Metadata;
}
