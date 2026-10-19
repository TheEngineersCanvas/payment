/**
 * Bachs API DTOs.
 *
 * Field names match the Bachs OpenAPI schema exactly (snake_case). These
 * types are structural descriptions of the wire format only; mapping into
 * domain objects happens in `bachs-mapper.ts`.
 *
 * Bachs asks integrations to parse leniently: unknown fields may be added at
 * any time, so only the fields we consume are declared and nothing validates
 * exhaustively.
 */

// ---------------------------------------------------------------------------
// Checkout sessions
// ---------------------------------------------------------------------------

export interface BachsMerchantIntent {
  readonly currency: string;
  readonly amount?: string;
  readonly price_type?: "fixed" | "custom" | "free";
  readonly preset_amount?: string;
  readonly minimum_amount?: string;
  readonly maximum_amount?: string;
  readonly currency_options?: Readonly<Record<string, string>>;
}

export interface BachsAdhocPriceInput {
  readonly price_type?: "fixed" | "custom" | "free";
  readonly amount?: string | null;
  readonly preset_amount?: string | null;
  readonly minimum_amount?: string | null;
  readonly maximum_amount?: string | null;
}

export interface BachsProductItemRequest {
  readonly product_id: string;
  readonly quantity?: number;
  readonly amount?: string | null;
  readonly pricing?: BachsAdhocPriceInput;
}

export interface BachsNewCustomerRequest {
  readonly email: string;
  readonly name?: string;
  readonly phone_number?: string;
}

export interface BachsExistingCustomerRequest {
  readonly customer_id: string;
}

export interface BachsCreateCheckoutSessionRequest {
  readonly pricing?: BachsMerchantIntent;
  readonly product_cart?: ReadonlyArray<BachsProductItemRequest>;
  readonly billing_currency?: string;
  readonly payment_method_types?: ReadonlyArray<string>;
  readonly success_url?: string;
  readonly cancel_url?: string;
  readonly customer?: BachsNewCustomerRequest | BachsExistingCustomerRequest;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly reference?: string;
  readonly expires_in_minutes?: number;
  readonly customer_creation?: "always" | "if_required";
  readonly save_payment_method?: boolean;
}

export interface BachsCreateCheckoutSessionResponse {
  readonly checkout_id: string;
  readonly checkout_url: string;
  readonly status: "open" | "completed" | "expired" | "cancelled";
  readonly expires_at?: string;
  readonly created_at?: string;
  readonly reference?: string | null;
  readonly platform_fee?: string | null;
  readonly destination_amount?: string | null;
}

export interface BachsCheckoutCustomer {
  readonly id?: string | null;
  readonly email?: string | null;
  readonly name?: string | null;
}

export interface BachsCheckoutCustomerDetails {
  readonly email?: string | null;
  readonly name?: string | null;
}

export interface BachsCheckoutRecurring {
  readonly interval: "day" | "week" | "month" | "year";
  readonly interval_count?: number;
}

export interface BachsResolvedProductItem {
  readonly product_id: string;
  readonly product_name?: string;
  readonly quantity: number;
  readonly unit_amount: string;
  readonly currency: string;
  readonly price_type?: "fixed" | "free" | "custom";
  readonly line_total: string;
}

/** Response shape of `GET /v1/checkout-sessions/{checkout_id}`. */
export interface BachsCheckoutSessionResponse {
  readonly checkout_id: string;
  readonly status: "open" | "completed" | "expired" | "cancelled";
  readonly amount: string;
  readonly currency: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly recurring?: BachsCheckoutRecurring | null;
  readonly payment_status?: BachsCheckoutPaymentStatus | null;
  readonly source_type?: string | null;
  readonly reference?: string | null;
  readonly charge?: BachsPaymentResponse | null;
  readonly payment_method?: string | null;
  readonly customer?: BachsCheckoutCustomer | null;
  readonly customer_details?: BachsCheckoutCustomerDetails | null;
  readonly success_url?: string | null;
  readonly cancel_url?: string | null;
  readonly products?: ReadonlyArray<BachsResolvedProductItem> | null;
  readonly billing_currency?: string | null;
  readonly metadata?: Readonly<Record<string, unknown>> | null;
  readonly expires_at?: string | null;
  readonly completed_at?: string | null;
}

export type BachsCheckoutPaymentStatus =
  | "requires_payment_method"
  | "requires_confirmation"
  | "requires_action"
  | "processing"
  | "succeeded"
  | "failed"
  | "canceled";

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

export type BachsPaymentStatus =
  | "created"
  | "processing"
  | "succeeded"
  | "accepted"
  | "failed"
  | "expired"
  | "cancelled"
  | "refunded"
  | "partially_refunded"
  | "auto_refunded"
  | "underpaid"
  | "overpaid";

export interface BachsFeeInfo {
  readonly amount: string;
  readonly currency: string;
}

export interface BachsPaymentProductItem {
  readonly product_id: string;
  readonly product_name: string;
  readonly quantity: number;
  readonly unit_amount: string;
  readonly currency: string;
  readonly line_total: string;
}

export interface BachsPaymentInvoiceInfo {
  readonly invoice_id: string;
  readonly number?: string | null;
  readonly subscription_id?: string | null;
  readonly period_start?: string;
  readonly period_end?: string;
  readonly kind?: "cycle" | "proration";
}

export interface BachsPaymentCustomer {
  readonly name?: string | null;
  readonly email?: string | null;
}

/** Response shape of `GET /v1/payments/{payment_id}`. */
export interface BachsPaymentResponse {
  readonly payment_id: string;
  readonly status: BachsPaymentStatus;
  readonly amount: string;
  readonly currency: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly reference?: string | null;
  readonly billing_reason?: "purchase" | "subscription_create" | "subscription_cycle" | "subscription_update";
  readonly checkout_id?: string | null;
  readonly is_refundable?: boolean | null;
  readonly amount_paid?: string | null;
  readonly amount_remaining?: string | null;
  readonly fee_usd?: string | null;
  readonly fees?: BachsFeeInfo | null;
  readonly fee_paid_by?: "merchant" | "platform" | null;
  readonly payment_method?: string | null;
  readonly channel?: string | null;
  readonly narration?: string | null;
  readonly meta?: Readonly<Record<string, unknown>> | null;
  readonly message?: string | null;
  readonly customer?: BachsPaymentCustomer | null;
  readonly line_items?: ReadonlyArray<BachsPaymentProductItem> | null;
  readonly subscription_id?: string | null;
  readonly invoice?: BachsPaymentInvoiceInfo | null;
  readonly refunds?: ReadonlyArray<string> | null;
  readonly completed_at?: string | null;
}

/** Item shape returned by `GET /v1/payments`. */
export interface BachsPaymentMethodInfo {
  readonly type?: string | null;
  readonly brand?: string | null;
  readonly last4?: string | null;
}

export interface BachsPaymentListItemResponse {
  readonly status: string;
  readonly amount: string;
  readonly currency: string;
  readonly customer_name: string;
  readonly customer_email: string;
  readonly reference?: string | null;
  readonly id?: string | null;
  readonly is_refundable?: boolean | null;
  readonly amount_paid?: string | null;
  readonly amount_remaining?: string | null;
  readonly settlement_amount?: string | null;
  readonly settlement_currency?: string | null;
  readonly fee?: string | null;
  /**
   * Retrieve returns a corridor string (`"NGN_CARD"`); list items return an
   * object (`{ type: "ngn_card", brand, last4 }`). Verified against the
   * sandbox on 2026-10-19.
   */
  readonly payment_method?: string | BachsPaymentMethodInfo | null;
  readonly meta?: Readonly<Record<string, unknown>> | null;
  readonly transaction_date?: string | null;
  readonly completed_at?: string | null;
  readonly description?: string | null;
}

export interface BachsPagination {
  readonly next_cursor?: string | null;
  readonly prev_cursor?: string | null;
  readonly has_more?: boolean;
  readonly limit?: number;
  readonly offset?: number;
  readonly returned?: number;
  readonly total?: number;
}

export interface BachsListResponse<T> {
  readonly items: ReadonlyArray<T>;
  readonly pagination: BachsPagination;
}

export type BachsPaymentListResponse = BachsListResponse<BachsPaymentListItemResponse>;

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

export interface BachsCreateRefundRequest {
  readonly charge_id: string;
  readonly reference: string;
  /**
   * Partial refund amount in the charge **settlement** currency (Bachs'
   * documented unit). Omit to refund the full remaining refundable balance.
   */
  readonly amount?: string;
  readonly reason?: string;
  readonly fee_bearer?: "org" | "customer";
  /**
   * The refund body carries its own idempotency key: "If you send the same
   * idempotency_key twice for the same charge, the second request returns the
   * existing refund."
   */
  readonly idempotency_key?: string;
}

export interface BachsRefundResponse {
  readonly refund_id: string;
  readonly charge_id: string;
  readonly reference: string;
  readonly status: "processing" | "success" | "failed";
  readonly requested_amount: string;
  readonly refunded_amount?: string | null;
  readonly refund_fee_amount?: string;
  readonly fee_bearer?: "org" | "customer";
  readonly reason?: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly completed_at?: string | null;
}

// ---------------------------------------------------------------------------
// Payout destinations and payouts (the SDK's transfer domain)
// ---------------------------------------------------------------------------

export interface BachsCreatePayoutDestinationRequest {
  readonly name?: string;
  readonly currency: string;
  readonly type?: "bank_account" | "mobile_money" | "crypto_wallet";
  readonly account_number?: string;
  readonly bank_code?: string;
  readonly account_name?: string;
  readonly bank_name?: string;
  readonly phone_number?: string;
  readonly mobile_provider?: string;
  readonly wallet_address?: string;
  readonly network?: string;
  /** UK sort code; Bachs also accepts it as `routing_number` for some countries. */
  readonly sort_code?: string;
  readonly routing_number?: string;
  readonly scheme?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface BachsPayoutDestinationResponse {
  readonly id: string;
  readonly name: string;
  readonly type: "bank_account" | "mobile_money" | "crypto_wallet";
  readonly currency: string;
  readonly status: "pending_review" | "approved" | "rejected";
  readonly status_reason?: string | null;
  readonly is_usable?: boolean;
  readonly is_default?: boolean;
  readonly account_number?: string | null;
  readonly account_name?: string | null;
  readonly bank_code?: string | null;
  readonly bank_name?: string | null;
  readonly phone_number?: string | null;
  readonly mobile_provider?: string | null;
  readonly wallet_address?: string | null;
  readonly network?: string | null;
  readonly created_at?: string | null;
  readonly updated_at?: string | null;
}

export interface BachsCreatePayoutRequest {
  readonly destination: string;
  /** Destination-currency amount. Mutually exclusive with `quote_id`. */
  readonly amount?: string;
  /** from `POST /v1/payouts/quotes`; required when the payout currency differs from the balance currency. */
  readonly quote_id?: string;
  /** Up to 128 characters. */
  readonly reference?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface BachsPayoutQuoteRequest {
  readonly from_currency: string;
  readonly to_currency: string;
  readonly amount: string;
}

export interface BachsPayoutQuoteResponse {
  readonly quote_id: string;
  readonly from_currency: string;
  readonly to_currency: string;
  readonly from_amount: string;
  readonly to_amount: string;
  readonly exchange_rate: string;
  readonly expires_at: string;
}

/**
 * `GET /v1/payments/charges/{charge_id}`. The only endpoint that publishes the
 * settlement side of a charge, which is the currency a partial refund is
 * sized in.
 */
export interface BachsChargeStatusResponse {
  readonly charge_id: string;
  readonly status: string;
  readonly amount?: string | null;
  readonly currency?: string | null;
  readonly settlement_currency?: string | null;
  readonly settlement_amount?: string | null;
}

export interface BachsPayoutResponse {
  readonly id: string;
  readonly status: "pending" | "processing" | "completed" | "failed";
  readonly amount: string;
  readonly currency: string;
  readonly source_currency?: string | null;
  readonly fee?: string | null;
  readonly total_debited?: string | null;
  readonly destination?: string | null;
  readonly reference?: string | null;
  readonly failure_reason?: string | null;
  readonly created_at?: string | null;
  readonly completed_at?: string | null;
}

export interface BachsPayoutListResponse {
  readonly total: number;
  readonly items: ReadonlyArray<BachsPayoutResponse>;
}

// ---------------------------------------------------------------------------
// Reference data
// ---------------------------------------------------------------------------

export interface BachsBank {
  readonly name: string;
  readonly code: string;
}

export interface BachsBankListResponse {
  readonly country?: string;
  readonly banks: ReadonlyArray<BachsBank>;
}

export interface BachsResolveBankAccountRequest {
  readonly account_number: string;
  readonly bank_code: string;
  readonly country?: string;
}

export interface BachsResolveBankAccountResponse {
  readonly resolved: boolean;
  readonly account_name?: string | null;
  readonly account_number?: string | null;
  readonly message?: string | null;
}

// ---------------------------------------------------------------------------
// Products (catalog)
// ---------------------------------------------------------------------------

export type BachsPriceType = "fixed" | "free" | "custom";

export interface BachsCurrencyOptionInput {
  readonly currency: string;
  readonly amount?: string | null;
  readonly preset_amount?: string | null;
  readonly minimum_amount?: string | null;
  readonly maximum_amount?: string | null;
}

export interface BachsPriceInput {
  readonly currency: string;
  readonly price_type?: BachsPriceType | null;
  readonly amount?: string | null;
  readonly preset_amount?: string | null;
  readonly minimum_amount?: string | null;
  readonly maximum_amount?: string | null;
  readonly currency_options?: ReadonlyArray<BachsCurrencyOptionInput> | null;
}

/**
 * Cadence as products express it (`frequency`). Checkout sessions report the
 * same idea as `interval_count` — the two are not interchangeable on the wire.
 */
export interface BachsProductCadence {
  readonly interval: "day" | "week" | "month" | "year";
  readonly frequency: number;
}

export interface BachsCreateProductRequest {
  readonly name: string;
  readonly description?: string | null;
  readonly price: BachsPriceInput;
  readonly billing_cycle?: BachsProductCadence | null;
  readonly trial_period?: BachsProductCadence | null;
  readonly metadata?: Readonly<Record<string, unknown>> | null;
}

export interface BachsUpdateProductRequest {
  readonly name?: string;
  readonly description?: string | null;
  readonly price?: {
    readonly amount?: string | null;
    readonly currency_options?: ReadonlyArray<BachsCurrencyOptionInput>;
  };
  readonly trial_period?: BachsProductCadence | null;
  readonly metadata?: Readonly<Record<string, unknown>> | null;
}

export interface BachsCurrencyOptionResponse {
  readonly currency: string;
  readonly amount?: string | null;
  readonly minimum_amount?: string | null;
  readonly maximum_amount?: string | null;
}

export interface BachsPriceResponse {
  readonly currency: string;
  readonly price_type?: BachsPriceType;
  readonly amount?: string | null;
  readonly preset_amount?: string | null;
  readonly minimum_amount?: string | null;
  readonly maximum_amount?: string | null;
  readonly currency_options?: ReadonlyArray<BachsCurrencyOptionResponse> | null;
}

export interface BachsProductResponse {
  readonly id: string;
  readonly organization_id?: string;
  readonly name: string;
  readonly description?: string | null;
  readonly price: BachsPriceResponse;
  readonly status: "active" | "archived";
  readonly billing_cycle?: BachsProductCadence | null;
  readonly trial_period?: BachsProductCadence | null;
  readonly metadata?: Readonly<Record<string, unknown>> | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly archived_at?: string | null;
}

export type BachsProductListResponse = BachsListResponse<BachsProductResponse>;

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

export type BachsSubscriptionStatus = "trialing" | "active" | "past_due" | "unpaid" | "canceled" | "paused";

export interface BachsSubscriptionCustomer {
  readonly customer_id: string;
  readonly email: string;
  readonly name?: string | null;
  readonly phone_number?: string | null;
  readonly metadata?: Readonly<Record<string, unknown>> | null;
  readonly created_at?: string | null;
  readonly updated_at?: string | null;
}

export interface BachsSubscriptionProductInfo {
  readonly id: string;
  readonly name: string;
  readonly description?: string | null;
  readonly status?: string;
  readonly billing_cycle?: BachsProductCadence | null;
  readonly trial_period?: BachsProductCadence | null;
  readonly created_at?: string | null;
  readonly updated_at?: string | null;
}

export interface BachsSubscriptionResponse {
  readonly id: string;
  readonly customer: BachsSubscriptionCustomer;
  readonly payment_method_id?: string | null;
  readonly status: BachsSubscriptionStatus;
  readonly currency: string;
  readonly amount: string;
  readonly billing_cycle: BachsProductCadence;
  readonly quantity?: number;
  readonly current_period_start?: string | null;
  readonly current_period_end?: string | null;
  readonly next_billed_at?: string | null;
  readonly trial_end?: string | null;
  readonly cancel_at_period_end?: boolean;
  readonly canceled_at?: string | null;
  readonly created_at?: string | null;
  readonly product?: BachsSubscriptionProductInfo | null;
  readonly metadata?: Readonly<Record<string, unknown>> | null;
}

export type BachsSubscriptionListResponse = BachsListResponse<BachsSubscriptionResponse>;

export interface BachsUpdateSubscriptionRequest {
  readonly product_id?: string;
  readonly trial_end?: string;
  readonly payment_method_id?: string;
  /** Bachs merges provided keys; an empty string clears every key. */
  readonly metadata?: Readonly<Record<string, unknown>> | "";
  readonly proration_behavior?: "invoice_now" | "next_cycle" | "none";
}

export interface BachsCancelSubscriptionRequest {
  readonly cancel_at_period_end?: boolean;
  readonly reason?: string;
}

// ---------------------------------------------------------------------------
// Customers and the customer portal
// ---------------------------------------------------------------------------

export interface BachsCreateCustomerRequest {
  readonly email: string;
  readonly name?: string | null;
  readonly phone_number?: string | null;
  readonly metadata?: Readonly<Record<string, unknown>> | null;
}

export interface BachsUpdateCustomerRequest {
  readonly email?: string;
  readonly name?: string | null;
  readonly phone_number?: string | null;
  readonly metadata?: Readonly<Record<string, unknown>> | null;
}

export interface BachsCustomerResponse {
  readonly customer_id: string;
  readonly email: string;
  readonly name?: string | null;
  readonly phone_number?: string | null;
  readonly metadata?: Readonly<Record<string, unknown>> | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface BachsCustomerListItemResponse {
  readonly customer_id: string;
  readonly email: string;
  readonly name?: string | null;
  readonly metadata?: Readonly<Record<string, unknown>> | null;
  readonly created_at: string;
}

export type BachsCustomerListResponse = BachsListResponse<BachsCustomerListItemResponse>;

export interface BachsPortalSessionResponse {
  readonly id: string;
  readonly url: string;
}

// ---------------------------------------------------------------------------
// Webhooks and errors
// ---------------------------------------------------------------------------

export interface BachsWebhookEnvelope {
  readonly id: string;
  readonly type: string;
  readonly created_at: string;
  readonly organization_id?: string;
  readonly account?: string;
  readonly data?: Readonly<Record<string, unknown>>;
}

export interface BachsErrorResponse {
  readonly error_code?: string;
  readonly detail?: string;
  readonly doc_url?: string;
  readonly errors?: ReadonlyArray<{ readonly field?: string; readonly message?: string }>;
  readonly details?: Readonly<Record<string, unknown>>;
}
