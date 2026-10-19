export interface PaystackBank {
  readonly id: number;
  readonly name: string;
  readonly code: string;
  readonly currency: string;
  readonly type?: string;
  readonly active?: boolean;
}

/**
 * Bank lists are the one Paystack list that documents cursor pagination
 * (`meta.next`) rather than a page count, so the meta shape is permissive.
 */
export interface PaystackBankListMeta {
  readonly total?: number;
  readonly perPage?: number;
  readonly page?: number;
  readonly pageCount?: number;
  readonly next?: string | null;
  readonly previous?: string | null;
}

export interface PaystackBankListResponse {
  readonly status: boolean;
  readonly message: string;
  readonly data: ReadonlyArray<PaystackBank>;
  readonly meta?: PaystackBankListMeta;
}

export interface PaystackResolveAccountResponse {
  readonly status: boolean;
  readonly message: string;
  readonly data: {
    readonly account_number: string;
    readonly account_name: string;
    readonly bank_id?: number;
  };
}

/**
 * `type` is country-specific (`nuban` for Nigeria, `ghipss` for Ghana,
 * `mobile_money` for Kenya and mobile wallets, `basa` for South Africa), so
 * the adapter derives it from the currency rather than pinning one value.
 */
export interface PaystackCreateRecipientRequest {
  readonly type: string;
  readonly name: string;
  readonly account_number: string;
  readonly bank_code: string;
  readonly currency: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}

export interface PaystackRecipientDetails {
  readonly authorization_code?: string | null;
  readonly account_number: string;
  readonly account_name: string;
  readonly bank_code: string;
  readonly bank_name: string;
}

export interface PaystackRecipientData {
  readonly id: number;
  readonly name: string;
  readonly type: string;
  readonly currency: string;
  readonly description?: string | null;
  readonly metadata: Readonly<Record<string, string | number | boolean>> | null;
  readonly domain: string;
  readonly details: PaystackRecipientDetails;
  readonly active: boolean;
  readonly is_deleted: boolean;
  /**
   * Paystack documents `createdAt`/`updatedAt` on recipient objects; the
   * snake_case spellings appear on other endpoints for the same fields, so a
   * reader must accept both (see `paystack-primitives.ts`).
   */
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly created_at?: string;
  readonly updated_at?: string;
  readonly recipient_code: string;
}

export interface PaystackCreateRecipientResponse {
  readonly status: boolean;
  readonly message: string;
  readonly data: PaystackRecipientData;
}

export interface PaystackTransferRequest {
  readonly source: "balance";
  readonly amount: number;
  readonly recipient: string;
  readonly reference: string;
  readonly reason?: string;
  readonly currency: string;
  /** Required for Kenya's MPESA Paybill and Till transfers. */
  readonly account_reference?: string;
}

export interface PaystackTransferData {
  readonly id: number;
  readonly integration: number;
  readonly domain: string;
  readonly amount: number;
  readonly currency: string;
  readonly source: string;
  readonly reason: string;
  /**
   * Create returns the recipient id; fetch and list return the full recipient
   * object. Both shapes are documented on the same endpoint family.
   */
  readonly recipient: number | PaystackRecipientData | null;
  readonly status: string;
  readonly transfer_code: string;
  readonly reference: string;
  readonly failures: ReadonlyArray<unknown> | null;
  readonly transferred_at: string | null;
  /** `createdAt`/`updatedAt` per Paystack's transfer samples; snake aliases tolerated. */
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly created_at?: string;
  readonly updated_at?: string;
  /** Fee charged for the transfer, in the transfer currency. */
  readonly fee_charged?: number | null;
  readonly fees_breakdown?: ReadonlyArray<unknown> | null;
}

export interface PaystackTransferResponse {
  readonly status: boolean;
  readonly message: string;
  readonly data: PaystackTransferData;
}

export interface PaystackTransferListMeta {
  readonly total: number;
  readonly skipped: number;
  readonly perPage: number;
  readonly page: number;
  readonly pageCount: number;
}

export interface PaystackTransferListResponse {
  readonly status: boolean;
  readonly message: string;
  readonly data: ReadonlyArray<PaystackTransferData>;
  readonly meta: PaystackTransferListMeta;
}
