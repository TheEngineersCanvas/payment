export type PaymentChannel =
  | "card"
  | "bank"
  | "ussd"
  | "qr"
  | "mobile_money"
  | "bank_transfer"
  /**
   * Bachs "Pay with OPay", available on NGN checkouts only. OPay payments
   * cannot be refunded through Bachs.
   */
  | "opay"
  | (string & {});
