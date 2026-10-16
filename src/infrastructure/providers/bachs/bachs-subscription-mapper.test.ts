import { describe, expect, it } from "vitest";
import { Money } from "../../../domain/money/money.js";
import { RecurringCadence } from "../../../domain/product/recurring-cadence.js";
import { isRecurring } from "../../../domain/product/product.js";
import {
  isSubscriptionActive,
  isSubscriptionDelinquent,
  isFinalSubscriptionStatus,
} from "../../../domain/subscription/subscription-status.js";
import {
  buildBachsCancelSubscription,
  buildBachsCreateCustomer,
  buildBachsCreateProduct,
  buildBachsUpdateCustomer,
  buildBachsUpdateProduct,
  buildBachsUpdateSubscription,
  mapBachsCustomer,
  mapBachsCustomerListResponse,
  mapBachsPortalSession,
  mapBachsProduct,
  mapBachsProductListResponse,
  mapBachsSubscription,
  mapBachsSubscriptionListResponse,
} from "./bachs-subscription-mapper.js";
import type {
  BachsProductResponse,
  BachsSubscriptionResponse,
} from "./bachs-types.js";

function product(overrides: Partial<BachsProductResponse> = {}): BachsProductResponse {
  return {
    id: "prod_1a2b3c4d5e6f7g8h",
    name: "Pro Plan",
    description: "Full access, billed monthly.",
    price: {
      currency: "USD",
      price_type: "fixed",
      amount: "29.00",
      preset_amount: null,
      minimum_amount: null,
      maximum_amount: null,
      currency_options: [
        { currency: "NGN", amount: "45000.00", minimum_amount: null, maximum_amount: null },
      ],
    },
    billing_cycle: { interval: "month", frequency: 1 },
    trial_period: { interval: "day", frequency: 14 },
    status: "active",
    metadata: { tier: "pro" },
    created_at: "2026-07-13T14:00:00.000Z",
    updated_at: "2026-07-13T14:00:00.000Z",
    archived_at: null,
    ...overrides,
  };
}

function subscription(overrides: Partial<BachsSubscriptionResponse> = {}): BachsSubscriptionResponse {
  return {
    id: "sub_1a2b3c4d5e",
    customer: {
      customer_id: "cust_1a2b3c4d5e6f",
      email: "jane@example.com",
      name: "Jane Doe",
      phone_number: "+2348012345678",
      metadata: { tier: "vip" },
      created_at: "2026-03-01T12:00:00Z",
      updated_at: "2026-03-01T12:00:00Z",
    },
    status: "active",
    currency: "USD",
    amount: "10.00",
    billing_cycle: { interval: "month", frequency: 1 },
    quantity: 1,
    current_period_start: "2026-04-01T00:00:00Z",
    current_period_end: "2026-05-01T00:00:00Z",
    next_billed_at: "2026-05-01T00:00:00Z",
    trial_end: null,
    cancel_at_period_end: false,
    canceled_at: null,
    created_at: "2026-03-01T12:00:00Z",
    product: { id: "prod_abc123", name: "Pro Plan", status: "active" },
    metadata: { plan: "pro" },
    ...overrides,
  };
}

describe("mapBachsProduct", () => {
  it("maps a recurring product with its cadence and trial", () => {
    const result = mapBachsProduct(product());
    expect(result.id).toBe("prod_1a2b3c4d5e6f7g8h");
    expect(result.providerId).toBe("bachs");
    expect(result.price.amount).toEqual({ amount: 2900, currency: "USD" });
    expect(result.billingCycle).toEqual({ interval: "month", frequency: 1 });
    expect(result.trialPeriod).toEqual({ interval: "day", frequency: 14 });
    expect(isRecurring(result)).toBe(true);
    expect(result.metadata).toEqual({ tier: "pro" });
  });

  it("maps local-currency price options", () => {
    const result = mapBachsProduct(product());
    expect(result.price.currencyOptions).toEqual([
      { currency: "NGN", amount: { amount: 4500000, currency: "NGN" }, minimumAmount: undefined, maximumAmount: undefined },
    ]);
  });

  it("maps a one-time product without a cadence", () => {
    const result = mapBachsProduct(
      product({ billing_cycle: null, trial_period: null, price: { currency: "USD", price_type: "fixed", amount: "5.00" } }),
    );
    expect(result.billingCycle).toBeUndefined();
    expect(isRecurring(result)).toBe(false);
  });

  it("maps pay-what-you-want bounds", () => {
    const result = mapBachsProduct(
      product({
        price: {
          currency: "USD",
          price_type: "custom",
          amount: null,
          preset_amount: "10.00",
          minimum_amount: "5.00",
          maximum_amount: "100.00",
        },
      }),
    );
    expect(result.price.priceType).toBe("custom");
    expect(result.price.amount).toBeUndefined();
    expect(result.price.presetAmount).toEqual({ amount: 1000, currency: "USD" });
    expect(result.price.minimumAmount).toEqual({ amount: 500, currency: "USD" });
    expect(result.price.maximumAmount).toEqual({ amount: 10000, currency: "USD" });
  });

  it("maps archived products and treats unknown statuses as not sellable", () => {
    expect(mapBachsProduct(product({ status: "archived", archived_at: "2026-08-01T00:00:00Z" })).status).toBe("archived");
    const unknown = { ...product(), status: "something_new" } as unknown as BachsProductResponse;
    expect(mapBachsProduct(unknown).status).toBe("archived");
  });

  it("maps product list pagination", () => {
    const page = mapBachsProductListResponse({
      items: [product()],
      pagination: { limit: 20, offset: 20, total: 41, next_cursor: "cur_40", has_more: true },
    });
    expect(page.page).toBe(2);
    expect(page.perPage).toBe(20);
    expect(page.total).toBe(41);
    expect(page.nextCursor).toBe("cur_40");
  });
});

describe("mapBachsSubscription", () => {
  it("maps an active subscription with its customer and product", () => {
    const result = mapBachsSubscription(subscription());
    expect(result.id).toBe("sub_1a2b3c4d5e");
    expect(result.status).toEqual({ kind: "active" });
    expect(result.amount).toEqual({ amount: 1000, currency: "USD" });
    expect(result.customer.id).toBe("cust_1a2b3c4d5e6f");
    expect(result.customer.email).toBe("jane@example.com");
    expect(result.customer.phone).toBe("+2348012345678");
    expect(result.productId).toBe("prod_abc123");
    expect(result.productName).toBe("Pro Plan");
    expect(result.billingCycle).toEqual({ interval: "month", frequency: 1 });
    expect(result.currentPeriodEnd).toEqual(new Date("2026-05-01T00:00:00Z"));
    expect(isSubscriptionActive(result.status)).toBe(true);
  });

  it("maps trialing with the trial end", () => {
    const result = mapBachsSubscription(
      subscription({ status: "trialing", trial_end: "2026-04-15T00:00:00Z" }),
    );
    expect(result.status).toEqual({ kind: "trialing", trialEnd: new Date("2026-04-15T00:00:00Z") });
    expect(isSubscriptionActive(result.status)).toBe(true);
  });

  it("maps delinquent statuses", () => {
    expect(mapBachsSubscription(subscription({ status: "past_due" })).status).toEqual({ kind: "pastDue" });
    expect(mapBachsSubscription(subscription({ status: "unpaid" })).status).toEqual({ kind: "unpaid" });
    expect(isSubscriptionDelinquent(mapBachsSubscription(subscription({ status: "past_due" })).status)).toBe(true);
  });

  it("maps cancellation and keeps the flag", () => {
    const result = mapBachsSubscription(
      subscription({ status: "canceled", canceled_at: "2026-06-01T00:00:00Z", cancel_at_period_end: true }),
    );
    expect(result.status).toEqual({ kind: "canceled", canceledAt: new Date("2026-06-01T00:00:00Z") });
    expect(result.cancelAtPeriodEnd).toBe(true);
    expect(isFinalSubscriptionStatus(result.status)).toBe(true);
  });

  it("never grants access for an unrecognised status", () => {
    const unknown = { ...subscription(), status: "something_new" } as unknown as BachsSubscriptionResponse;
    const result = mapBachsSubscription(unknown);
    expect(result.status).toEqual({ kind: "paused" });
    expect(isSubscriptionActive(result.status)).toBe(false);
  });

  it("falls back to the creation date when period fields are absent", () => {
    const result = mapBachsSubscription(
      subscription({ current_period_start: null, current_period_end: null }),
    );
    expect(result.currentPeriodStart).toEqual(new Date("2026-03-01T12:00:00Z"));
    expect(result.currentPeriodEnd).toEqual(new Date("2026-03-01T12:00:00Z"));
  });

  it("maps subscription list pagination", () => {
    const page = mapBachsSubscriptionListResponse({
      items: [subscription()],
      pagination: { limit: 50, offset: 0, total: 1, next_cursor: null, has_more: false },
    });
    expect(page.total).toBe(1);
    expect(page.nextCursor).toBeNull();
  });
});

describe("customer mapping", () => {
  it("maps a customer detail with phone", () => {
    const result = mapBachsCustomer({
      customer_id: "cust_1",
      email: "ada@example.com",
      name: "Ada Lovelace",
      phone_number: "+2348012345678",
      metadata: { tier: "vip" },
      created_at: "2026-07-13T14:00:00.000Z",
      updated_at: "2026-07-13T14:00:00.000Z",
    });
    expect(result).toEqual({
      id: "cust_1",
      email: "ada@example.com",
      phone: "+2348012345678",
      name: "Ada Lovelace",
      metadata: { tier: "vip" },
    });
  });

  it("maps a customer list item without a phone field", () => {
    const result = mapBachsCustomer({
      customer_id: "cust_1",
      email: "ada@example.com",
      metadata: null,
      created_at: "2026-07-13T14:00:00.000Z",
    });
    expect(result.phone).toBeUndefined();
    expect(result.name).toBeUndefined();
    expect(result.metadata).toEqual({});
  });

  it("maps customer list pagination", () => {
    const page = mapBachsCustomerListResponse({
      items: [{ customer_id: "cust_1", email: "ada@example.com", metadata: null, created_at: "2026-07-13T14:00:00.000Z" }],
      pagination: { limit: 50, offset: 0, total: 1 },
    });
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(1);
  });

  it("maps a portal session", () => {
    expect(mapBachsPortalSession({ id: "psn_9f2c4a7b1d3e", url: "https://portal.bachs.io/s/abc" })).toEqual({
      id: "psn_9f2c4a7b1d3e",
      url: "https://portal.bachs.io/s/abc",
    });
  });
});

describe("request builders", () => {
  it("renders product prices as decimal strings", () => {
    const result = buildBachsCreateProduct({
      name: "Pro Plan",
      price: { priceType: "fixed", currency: "USD", amount: Money({ amount: 2900, currency: "USD" }) },
      billingCycle: RecurringCadence({ interval: "month", frequency: 1 }),
      trialPeriod: RecurringCadence({ interval: "day", frequency: 14 }),
    });

    expect(result.price).toEqual({
      currency: "USD",
      price_type: "fixed",
      amount: "29.00",
      preset_amount: undefined,
      minimum_amount: undefined,
      maximum_amount: undefined,
      currency_options: undefined,
    });
    expect(result.billing_cycle).toEqual({ interval: "month", frequency: 1 });
    expect(result.trial_period).toEqual({ interval: "day", frequency: 14 });
  });

  it("renders pay-what-you-want bounds and local prices", () => {
    const result = buildBachsCreateProduct({
      name: "Donation",
      price: {
        priceType: "custom",
        currency: "USD",
        presetAmount: Money({ amount: 1000, currency: "USD" }),
        minimumAmount: Money({ amount: 500, currency: "USD" }),
        maximumAmount: Money({ amount: 10000, currency: "USD" }),
        currencyOptions: [{ currency: "NGN", amount: Money({ amount: 4500000, currency: "NGN" }) }],
      },
    });

    expect(result.price.preset_amount).toBe("10.00");
    expect(result.price.minimum_amount).toBe("5.00");
    expect(result.price.maximum_amount).toBe("100.00");
    expect(result.price.currency_options).toEqual([{ currency: "NGN", amount: "45000.00", minimum_amount: undefined, maximum_amount: undefined }]);
  });

  it("only sends price fields that were provided on update", () => {
    expect(buildBachsUpdateProduct({ name: "Renamed" }).price).toBeUndefined();
    expect(buildBachsUpdateProduct({ amount: Money({ amount: 3900, currency: "USD" }) }).price).toEqual({
      amount: "39.00",
      currency_options: undefined,
    });
  });

  it("renders subscription updates with an ISO trial end", () => {
    const result = buildBachsUpdateSubscription({
      trialEnd: new Date("2026-08-10T12:00:00Z"),
      prorationBehavior: "next_cycle",
    });
    expect(result.trial_end).toBe("2026-08-10T12:00:00.000Z");
    expect(result.proration_behavior).toBe("next_cycle");
    expect(result.product_id).toBeUndefined();
  });

  it("omits the cancel body when no options were given", () => {
    expect(buildBachsCancelSubscription({})).toBeUndefined();
    expect(buildBachsCancelSubscription({ atPeriodEnd: true, reason: "too expensive" })).toEqual({
      cancel_at_period_end: true,
      reason: "too expensive",
    });
  });

  it("renders customer create and update bodies", () => {
    expect(buildBachsCreateCustomer({ email: "ada@example.com", name: "Ada", phone: "+2348012345678", metadata: { tier: "vip" } })).toEqual({
      email: "ada@example.com",
      name: "Ada",
      phone_number: "+2348012345678",
      metadata: { tier: "vip" },
    });
    expect(buildBachsUpdateCustomer({ name: "Ada L" })).toEqual({
      email: undefined,
      name: "Ada L",
      phone_number: undefined,
      metadata: undefined,
    });
  });
});
