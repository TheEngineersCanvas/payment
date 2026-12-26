import type { Currency } from "../../../domain/money/currency.js";
import type { PaymentChannel } from "../../../domain/payment/payment-channel.js";

const CARD_CORRIDORS: Readonly<Record<string, string>> = {
  USD: "USD_CARD",
  NGN: "NGN_CARD",
};

const MOMO_CORRIDORS: Readonly<Record<string, string>> = {
  GHS: "MOMO_GHS",
  KES: "MOMO_KES",
  TZS: "MOMO_TZS",
  UGX: "MOMO_UGX",
  XAF: "MOMO_XAF",
  XOF: "MOMO_XOF",
  RWF: "MOMO_RWF",
  MWK: "MOMO_MWK",
  ZMW: "MOMO_ZMW",
};

export type BachsCorridorResolution =
  | { readonly kind: "unrestricted" }
  | { readonly kind: "restricted"; readonly paymentMethodTypes: ReadonlyArray<string> }
  | {
      readonly kind: "invalid";
      readonly reason:
        | "opay_requires_amount_currency"
        | "opay_requires_ngn"
        | "opay_corridor_unavailable";
      readonly currency?: Currency;
    };

/**
 * Resolves requested domain channels to Bachs currency-bound checkout
 * corridors. OPay is deliberately fail-closed: it exists only for NGN
 * checkouts with a known amount currency, and an explicit OPay request must
 * never silently degrade to an unrestricted checkout.
 *
 * Other channels keep the best-effort behaviour: unmappable channels are
 * omitted, and a request with no usable corridors stays unrestricted.
 */
export function resolveBachsCorridors(
  channels: ReadonlyArray<PaymentChannel> | undefined,
  currencyCode: Currency | undefined,
): BachsCorridorResolution {
  if (!channels) return { kind: "unrestricted" };

  const requestsOpay = channels.includes("opay");
  if (requestsOpay) {
    if (!currencyCode) {
      return { kind: "invalid", reason: "opay_requires_amount_currency" };
    }
    if (currencyCode !== "NGN") {
      return { kind: "invalid", reason: "opay_requires_ngn", currency: currencyCode };
    }
  }

  const corridors = new Set<string>();
  for (const channel of channels) {
    switch (channel) {
      case "card": {
        const corridor = currencyCode ? CARD_CORRIDORS[currencyCode] : undefined;
        if (corridor) corridors.add(corridor);
        break;
      }
      case "bank_transfer":
        if (currencyCode === "NGN") corridors.add("NGN_BANK_TRANSFER");
        break;
      case "mobile_money": {
        const corridor = currencyCode ? MOMO_CORRIDORS[currencyCode] : undefined;
        if (corridor) corridors.add(corridor);
        break;
      }
      case "opay":
        // The OPay guard above guarantees NGN by this point.
        if (currencyCode === "NGN") corridors.add("NGN_OPAY");
        break;
      default:
        break;
    }
  }

  if (corridors.size === 0) {
    return requestsOpay
      ? { kind: "invalid", reason: "opay_corridor_unavailable" }
      : { kind: "unrestricted" };
  }

  // Defence in depth: any future change to the OPay mapping must fail closed
  // rather than send a checkout that offers every enabled corridor.
  if (requestsOpay && !corridors.has("NGN_OPAY")) {
    return { kind: "invalid", reason: "opay_corridor_unavailable" };
  }

  return { kind: "restricted", paymentMethodTypes: [...corridors] };
}
