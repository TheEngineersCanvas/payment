import { describe, expect, it } from "vitest";
import { Money } from "../../../domain/money/money.js";
import type { Currency } from "../../../domain/money/currency.js";
import { ValidationError } from "../../../errors/validation-error.js";
import { currencyExponent, fromBachsAmount, toBachsAmount } from "./bachs-money.js";

describe("currencyExponent", () => {
  it("returns 2 for two-decimal currencies Bachs supports", () => {
    for (const code of ["USD", "NGN", "GHS", "KES", "MWK", "RWF", "TZS", "UGX", "ZMW", "GBP", "EUR"]) {
      expect(currencyExponent(code as Currency)).toBe(2);
    }
  });

  it("returns 0 for the CFA franc currencies", () => {
    expect(currencyExponent("XOF" as Currency)).toBe(0);
    expect(currencyExponent("XAF" as Currency)).toBe(0);
  });
});

describe("toBachsAmount", () => {
  it("renders minor units as a decimal string", () => {
    expect(toBachsAmount(Money({ amount: 2900, currency: "USD" }))).toBe("29.00");
    expect(toBachsAmount(Money({ amount: 7500000, currency: "NGN" }))).toBe("75000.00");
  });

  it("pads amounts below one major unit", () => {
    expect(toBachsAmount(Money({ amount: 5, currency: "USD" }))).toBe("0.05");
    expect(toBachsAmount(Money({ amount: 1, currency: "USD" }))).toBe("0.01");
  });

  it("renders zero", () => {
    expect(toBachsAmount(Money({ amount: 0, currency: "USD" }))).toBe("0.00");
  });

  it("renders zero-decimal currencies without a fractional part", () => {
    expect(toBachsAmount(Money({ amount: 500, currency: "XOF" }))).toBe("500");
    expect(toBachsAmount(Money({ amount: 0, currency: "XAF" }))).toBe("0");
  });

  it("never produces floating point artefacts", () => {
    // 0.29 * 100 === 28.999999999999996 in IEEE-754; string math must not.
    expect(toBachsAmount(Money({ amount: 29, currency: "USD" }))).toBe("0.29");
    expect(toBachsAmount(Money({ amount: 70, currency: "USD" }))).toBe("0.70");
    expect(toBachsAmount(Money({ amount: 1145, currency: "USD" }))).toBe("11.45");
  });
});

describe("fromBachsAmount", () => {
  it("parses whole major units", () => {
    expect(fromBachsAmount("29.00", "USD")).toEqual({ amount: 2900, currency: "USD" });
    expect(fromBachsAmount("75000.00", "NGN")).toEqual({ amount: 7500000, currency: "NGN" });
  });

  it("parses amounts without a decimal point", () => {
    expect(fromBachsAmount("29", "USD")).toEqual({ amount: 2900, currency: "USD" });
  });

  it("parses partial precision", () => {
    expect(fromBachsAmount("29.9", "USD")).toEqual({ amount: 2990, currency: "USD" });
    expect(fromBachsAmount("0.05", "USD")).toEqual({ amount: 5, currency: "USD" });
  });

  it("parses zero-decimal currencies", () => {
    expect(fromBachsAmount("500", "XOF")).toEqual({ amount: 500, currency: "XOF" });
    expect(fromBachsAmount("500.00", "XOF")).toEqual({ amount: 500, currency: "XOF" });
  });

  it("round-trips every supported currency", () => {
    const cases: ReadonlyArray<readonly [number, string]> = [
      [29, "USD"], [2900, "NGN"], [1, "USD"], [0, "USD"],
      [999999, "KES"], [500, "XOF"], [12345678, "GHS"],
    ];
    for (const [amount, currency] of cases) {
      const money = Money({ amount, currency });
      expect(fromBachsAmount(toBachsAmount(money), currency as Currency)).toEqual(money);
    }
  });

  it("rejects malformed values", () => {
    expect(() => fromBachsAmount("abc", "USD")).toThrow(ValidationError);
    expect(() => fromBachsAmount("-1.00", "USD")).toThrow(ValidationError);
    expect(() => fromBachsAmount("1,000.00", "USD")).toThrow(ValidationError);
    expect(() => fromBachsAmount("", "USD")).toThrow(ValidationError);
    expect(() => fromBachsAmount("1.2.3", "USD")).toThrow(ValidationError);
  });

  it("rejects more precision than the currency allows", () => {
    expect(() => fromBachsAmount("12.345", "USD")).toThrow(ValidationError);
    expect(() => fromBachsAmount("1.5", "XOF")).toThrow(ValidationError);
  });

  it("tolerates trailing zeros beyond the currency precision", () => {
    expect(fromBachsAmount("500.00", "XOF")).toEqual({ amount: 500, currency: "XOF" });
    expect(fromBachsAmount("1.000", "USD")).toEqual({ amount: 100, currency: "USD" });
  });

  it("rejects values beyond the safe integer range", () => {
    expect(() => fromBachsAmount("99999999999999999.99", "USD")).toThrow(ValidationError);
  });
});
