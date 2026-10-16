/**
 * A short-lived, pre-authenticated session that opens the provider's hosted
 * customer portal as one specific customer.
 *
 * The URL is a credential: it works on any device and must never be logged,
 * cached, or shared. Mint a fresh session per request.
 */
export interface PortalSession {
  /** Session id (for example `psn_...`). Correlation only, not a credential. */
  readonly id?: string;
  /** Redirect URL for the customer. */
  readonly url: string;
}
