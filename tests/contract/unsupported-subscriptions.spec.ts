import { describe, it, expect } from "vitest";
import { createPaymentClient } from "../../src/public-api/client.js";
import { UnsupportedProviderError } from "../../src/errors/unsupported-provider-error.js";
import { ValidationError } from "../../src/errors/validation-error.js";
import { ErrorCategory, ErrorCode } from "../../src/errors/error-codes.js";
import { MockHttpClient } from "../helpers/mock-http-client.js";

function paystackClient() {
  return createPaymentClient({
    providers: { paystack: { secretKey: "sk_test_fake" } },
    defaultProvider: "paystack",
  });
}

function bachsClient(http: MockHttpClient) {
  return createPaymentClient({
    providers: { bachs: { secretKey: "sk_sandbox_fake", webhookSecret: "whsec_test_123" } },
    defaultProvider: "bachs",
    httpClient: http,
  });
}

describe("billing facades on a provider without the subscription capability", () => {
  it("returns an UnsupportedProviderError from every facade method", async () => {
    const client = paystackClient();

    const results = [
      await client.products.list(),
      await client.products.fetch("prod_1"),
      await client.products.create({ name: "x", price: { priceType: "free", currency: "NGN" } }),
      await client.products.archive("prod_1"),
      await client.subscriptions.list(),
      await client.subscriptions.fetch("sub_1"),
      await client.subscriptions.cancel("sub_1"),
      await client.customers.list(),
      await client.customers.create({ email: "a@example.com" }),
      await client.customers.createPortalSession("cust_1"),
    ];

    for (const result of results) {
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.error).toBeInstanceOf(UnsupportedProviderError);
      expect(result.error.code).toBe(ErrorCode.UNSUPPORTED);
      expect(result.error.category).toBe(ErrorCategory.UNSUPPORTED);
      expect(result.error.isRetryable).toBe(false);
      expect(result.error.provider).toBe("paystack");
      expect(result.error.message).toContain("paystack");
    }
  });

  it("does not throw for a missing capability", async () => {
    const client = paystackClient();
    await expect(client.subscriptions.list()).resolves.toMatchObject({ ok: false });
  });
});

describe("billing facades on Bachs", () => {
  it("serves products, subscriptions, and customers", async () => {
    const http = new MockHttpClient();
    http.setResponse("GET", "/v1/products", {
      status: 200,
      body: JSON.stringify({ items: [], pagination: { limit: 20, offset: 0, total: 0 } }),
    });
    http.setResponse("GET", "/v1/subscriptions", {
      status: 200,
      body: JSON.stringify({ items: [], pagination: { limit: 50, offset: 0, total: 0 } }),
    });
    http.setResponse("GET", "/v1/customers", {
      status: 200,
      body: JSON.stringify({ items: [], pagination: { limit: 50, offset: 0, total: 0 } }),
    });

    const client = bachsClient(http);

    expect((await client.products.list()).ok).toBe(true);
    expect((await client.subscriptions.list()).ok).toBe(true);
    expect((await client.customers.list()).ok).toBe(true);
  });

  it("throws when a subscription update has no intent", async () => {
    const client = bachsClient(new MockHttpClient());
    await expect(client.subscriptions.update("sub_1", {})).rejects.toThrow(ValidationError);
  });

  it("throws when a subscription update combines intents", async () => {
    const client = bachsClient(new MockHttpClient());
    await expect(
      client.subscriptions.update("sub_1", {
        productId: "prod_2",
        trialEnd: new Date("2026-08-10T12:00:00Z"),
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("sends a single-intent update", async () => {
    const http = new MockHttpClient();
    http.setResponse("PATCH", "/v1/subscriptions/sub_1", {
      status: 200,
      body: JSON.stringify({
        id: "sub_1",
        customer: { customer_id: "cust_1", email: "jane@example.com" },
        status: "active",
        currency: "USD",
        amount: "10.00",
        billing_cycle: { interval: "month", frequency: 1 },
        created_at: "2026-03-01T12:00:00Z",
        current_period_start: "2026-04-01T00:00:00Z",
        current_period_end: "2026-05-01T00:00:00Z",
      }),
    });

    const client = bachsClient(http);
    const result = await client.subscriptions.update("sub_1", { productId: "prod_2" });

    expect(result.ok).toBe(true);
    const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as { product_id?: string };
    expect(body.product_id).toBe("prod_2");
  });

  it("emits subscription events to subscribers", async () => {
    const http = new MockHttpClient();
    http.setResponse("DELETE", "/v1/subscriptions/sub_1", {
      status: 200,
      body: JSON.stringify({
        id: "sub_1",
        customer: { customer_id: "cust_1", email: "jane@example.com" },
        status: "canceled",
        canceled_at: "2026-08-01T00:00:00Z",
        currency: "USD",
        amount: "10.00",
        billing_cycle: { interval: "month", frequency: 1 },
        created_at: "2026-03-01T12:00:00Z",
        current_period_start: "2026-04-01T00:00:00Z",
        current_period_end: "2026-05-01T00:00:00Z",
      }),
    });

    const client = bachsClient(http);
    const seen: string[] = [];
    client.events.on("subscription.canceled", (event) => {
      seen.push(event.subscription.id);
    });

    const result = await client.subscriptions.cancel("sub_1", { atPeriodEnd: false });

    expect(result.ok).toBe(true);
    expect(seen).toEqual(["sub_1"]);
  });
});
