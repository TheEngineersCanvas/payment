import { describe, expect, it } from "vitest";
import { resolveBachsCorridors } from "./bachs-corridors.js";

describe("resolveBachsCorridors", () => {
  it("maps an explicit OPay request on NGN to NGN_OPAY only", () => {
    expect(resolveBachsCorridors(["opay"], "NGN")).toEqual({
      kind: "restricted",
      paymentMethodTypes: ["NGN_OPAY"],
    });
  });

  it("combines OPay with another requested channel without adding extras", () => {
    expect(resolveBachsCorridors(["opay", "bank_transfer"], "NGN")).toEqual({
      kind: "restricted",
      paymentMethodTypes: ["NGN_OPAY", "NGN_BANK_TRANSFER"],
    });
    expect(resolveBachsCorridors(["bank_transfer", "opay"], "NGN")).toEqual({
      kind: "restricted",
      paymentMethodTypes: ["NGN_BANK_TRANSFER", "NGN_OPAY"],
    });
    expect(resolveBachsCorridors(["opay", "opay", "bank_transfer"], "NGN")).toEqual({
      kind: "restricted",
      paymentMethodTypes: ["NGN_OPAY", "NGN_BANK_TRANSFER"],
    });
  });

  it("fails closed for OPay outside NGN without mapping companion channels", () => {
    expect(resolveBachsCorridors(["opay", "card"], "USD")).toEqual({
      kind: "invalid",
      reason: "opay_requires_ngn",
      currency: "USD",
    });
  });

  it("fails closed when an OPay request has no amount currency", () => {
    expect(resolveBachsCorridors(["opay"], undefined)).toEqual({
      kind: "invalid",
      reason: "opay_requires_amount_currency",
    });
  });

  it("returns NGN_OPAY when OPay is combined with an unmappable channel", () => {
    expect(resolveBachsCorridors(["opay", "crypto"], "NGN")).toEqual({
      kind: "restricted",
      paymentMethodTypes: ["NGN_OPAY"],
    });
  });

  it("preserves unrestricted behaviour when no channel is supplied", () => {
    expect(resolveBachsCorridors(undefined, "NGN")).toEqual({ kind: "unrestricted" });
    expect(resolveBachsCorridors([], "NGN")).toEqual({ kind: "unrestricted" });
  });

  it("preserves best-effort mapping for other channels", () => {
    expect(resolveBachsCorridors(["card"], "USD")).toEqual({
      kind: "restricted",
      paymentMethodTypes: ["USD_CARD"],
    });
    expect(resolveBachsCorridors(["mobile_money"], "XAF")).toEqual({
      kind: "restricted",
      paymentMethodTypes: ["MOMO_XAF"],
    });
    expect(resolveBachsCorridors(["bank_transfer"], "NGN")).toEqual({
      kind: "restricted",
      paymentMethodTypes: ["NGN_BANK_TRANSFER"],
    });
    expect(resolveBachsCorridors(["crypto"], "NGN")).toEqual({ kind: "unrestricted" });
    expect(resolveBachsCorridors(["card"], undefined)).toEqual({ kind: "unrestricted" });
  });
});
