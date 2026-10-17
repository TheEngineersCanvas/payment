import { describe, it, expect } from "vitest";
import { createPaymentClient } from "../../src/public-api/client.js";
import { UnsupportedProviderError } from "../../src/errors/unsupported-provider-error.js";
import { MockHttpClient } from "../../src/infrastructure/http/mock-http-client.js";

/**
 * Exercises every catalog/billing facade method through `createPaymentClient`,
 * on both sides of the capability boundary:
 *  - a provider without the capability must resolve to `UnsupportedProviderError`
 *    (the guard in each facade method), never throw;
 *  - Bachs must reach the provider (the wiring, not just the adapter).
 */

const PRODUCT = JSON.stringify({
  id: "prod_1",
  name: "Pro",
  price: { currency: "USD", price_type: "fixed", amount: "29.00" },
  status: "active",
  created_at: "2026-10-17T10:00:00.000Z",
  updated_at: "2026-10-17T10:00:00.000Z",
});

const SUBSCRIPTION = JSON.stringify({
  id: "sub_1",
  customer: { customer_id: "cust_1", email: "ada@example.com" },
  status: "active",
  currency: "USD",
  amount: "10.00",
  billing_cycle: { interval: "month", frequency: 1 },
  created_at: "2026-10-01T10:00:00.000Z",
  current_period_start: "2026-10-01T10:00:00.000Z",
  current_period_end: "2026-11-01T10:00:00.000Z",
});

const CUSTOMER = JSON.stringify({
  customer_id: "cust_1",
  email: "ada@example.com",
  name: "Ada Lovelace",
  created_at: "2026-10-17T10:00:00.000Z",
  updated_at: "2026-10-17T10:00:00.000Z",
});

const PAGINATION = { limit: 50, offset: 0, total: 1 };

function paystackClient() {
  return createPaymentClient({
    providers: { paystack: { secretKey: "sk_test_fake" } },
    defaultProvider: "paystack",
  });
}

function bachsClient(http: MockHttpClient) {
  return createPaymentClient({
    providers: { bachs: { secretKey: "sk_sandbox_fake", webhookSecret: "whsec_test" } },
    defaultProvider: "bachs",
    httpClient: http,
  });
}

describe("billing facades without the capability (Paystack)", () => {
  it("returns UnsupportedProviderError from every product method", async () => {
    const client = paystackClient();
    const results = [
      await client.products.list(),
      await client.products.fetch("prod_1"),
      await client.products.create({ name: "x", price: { priceType: "free", currency: "NGN" } }),
      await client.products.update("prod_1", { name: "y" }),
      await client.products.archive("prod_1"),
      await client.products.unarchive("prod_1"),
    ];

    for (const result of results) {
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.error).toBeInstanceOf(UnsupportedProviderError);
    }
  });

  it("returns UnsupportedProviderError from every subscription method", async () => {
    const client = paystackClient();
    const results = [
      await client.subscriptions.list(),
      await client.subscriptions.fetch("sub_1"),
      await client.subscriptions.update("sub_1", { productId: "prod_2" }),
      await client.subscriptions.cancel("sub_1"),
    ];

    for (const result of results) {
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.error).toBeInstanceOf(UnsupportedProviderError);
    }
  });

  it("returns UnsupportedProviderError from every customer method", async () => {
    const client = paystackClient();
    const results = [
      await client.customers.list(),
      await client.customers.fetch("cust_1"),
      await client.customers.create({ email: "ada@example.com" }),
      await client.customers.update("cust_1", { name: "Ada" }),
      await client.customers.createPortalSession("cust_1"),
    ];

    for (const result of results) {
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.error).toBeInstanceOf(UnsupportedProviderError);
    }
  });
});

describe("billing facades on Bachs reach the provider", () => {
  const BASE_URL = "https://sandbox-api.bachs.io";

  function stubEverything(http: MockHttpClient): void {
    // Exact method+URL lookups win first; the fallback matches the first stub
    // whose pattern is a substring of the request URL and ignores the method.
    // Pattern stubs therefore come first (they are prefixes of the exact URLs).
    http
      .on("GET", "/v1/products", { status: 200, body: JSON.stringify({ items: [JSON.parse(PRODUCT) as object], pagination: PAGINATION }) })
      .on("GET", "/v1/subscriptions", { status: 200, body: JSON.stringify({ items: [JSON.parse(SUBSCRIPTION) as object], pagination: PAGINATION }) })
      .on("GET", "/v1/customers", { status: 200, body: JSON.stringify({ items: [JSON.parse(CUSTOMER) as object], pagination: PAGINATION }) })
      .on("GET", `${BASE_URL}/v1/products/prod_1`, { status: 200, body: PRODUCT })
      .on("POST", `${BASE_URL}/v1/products`, { status: 201, body: PRODUCT })
      .on("POST", `${BASE_URL}/v1/products/prod_1/archive`, { status: 200, body: PRODUCT })
      .on("POST", `${BASE_URL}/v1/products/prod_1/unarchive`, { status: 200, body: PRODUCT })
      .on("PATCH", `${BASE_URL}/v1/products/prod_1`, { status: 200, body: PRODUCT })
      .on("GET", `${BASE_URL}/v1/subscriptions/sub_1`, { status: 200, body: SUBSCRIPTION })
      .on("PATCH", `${BASE_URL}/v1/subscriptions/sub_1`, { status: 200, body: SUBSCRIPTION })
      .on("DELETE", `${BASE_URL}/v1/subscriptions/sub_1`, { status: 200, body: SUBSCRIPTION })
      .on("GET", `${BASE_URL}/v1/customers/cust_1`, { status: 200, body: CUSTOMER })
      .on("PATCH", `${BASE_URL}/v1/customers/cust_1`, { status: 200, body: CUSTOMER })
      .on("POST", `${BASE_URL}/v1/customers/cust_1/portal-sessions`, {
        status: 200,
        body: JSON.stringify({ id: "psn_1", url: "https://portal.bachs.io/s/abc" }),
      })
      .on("POST", `${BASE_URL}/v1/customers`, { status: 201, body: CUSTOMER });
  }

  it("serves every product method", async () => {
    const http = new MockHttpClient();
    stubEverything(http);
    const client = bachsClient(http);

    const listed = await client.products.list();
    const fetched = await client.products.fetch("prod_1");
    const created = await client.products.create({
      name: "Pro",
      price: { priceType: "fixed", currency: "USD", amount: undefined },
    });
    const updated = await client.products.update("prod_1", { name: "Pro 2" });
    const archived = await client.products.archive("prod_1");
    const restored = await client.products.unarchive("prod_1");

    for (const result of [listed, fetched, created, updated, archived, restored]) {
      expect(result.ok).toBe(true);
    }
  });

  it("serves every subscription method", async () => {
    const http = new MockHttpClient();
    stubEverything(http);
    const client = bachsClient(http);

    const listed = await client.subscriptions.list({ customerId: "cust_1" });
    const fetched = await client.subscriptions.fetch("sub_1");
    const updated = await client.subscriptions.update("sub_1", { productId: "prod_2" });
    const canceled = await client.subscriptions.cancel("sub_1", { atPeriodEnd: true });

    for (const result of [listed, fetched, updated, canceled]) {
      expect(result.ok).toBe(true);
    }
    expect(http.getRequests().some((request) => request.method === "DELETE")).toBe(true);
  });

  it("serves every customer method including the portal session", async () => {
    const http = new MockHttpClient();
    stubEverything(http);
    const client = bachsClient(http);

    const listed = await client.customers.list({ search: "ada" });
    const fetched = await client.customers.fetch("cust_1");
    const created = await client.customers.create({ email: "ada@example.com" });
    const updated = await client.customers.update("cust_1", { name: "Ada L" });
    const portal = await client.customers.createPortalSession("cust_1");

    for (const result of [listed, fetched, created, updated, portal]) {
      expect(result.ok).toBe(true);
    }

    const portalRequest = http.getRequests().find((request) => request.url.includes("portal-sessions"));
    expect(portalRequest?.method).toBe("POST");
  });
});
