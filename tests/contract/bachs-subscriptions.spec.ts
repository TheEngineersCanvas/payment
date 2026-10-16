import { describe, it, expect, beforeEach } from "vitest";
import { BachsAdapter } from "../../src/infrastructure/providers/bachs/bachs-adapter.js";
import { isSubscriptionProvider } from "../../src/application/ports/subscription-provider.js";
import { Money } from "../../src/domain/money/money.js";
import { PaymentReference } from "../../src/domain/reference/payment-reference.js";
import { RecurringCadence } from "../../src/domain/product/recurring-cadence.js";
import type { ProviderConfig } from "../../src/application/ports/provider-factory.js";
import { HmacWebhookVerifier } from "../../src/infrastructure/webhook/hmac-webhook-verifier.js";
import { MockHttpClient } from "../helpers/mock-http-client.js";
import { NoopLogger } from "../../src/infrastructure/logging/noop-logger.js";
import { SystemClock } from "../../src/infrastructure/clock/system-clock.js";
import { UlidIdGenerator } from "../../src/infrastructure/id/ulid-id-generator.js";
import { InMemoryEventBus } from "../../src/infrastructure/event-bus/in-memory-event-bus.js";

const BASE_URL = "https://sandbox-api.bachs.io";
const WEBHOOK_SECRET = "whsec_test_123";

function createAdapter(http: MockHttpClient): BachsAdapter {
  const config: ProviderConfig = {
    secretKey: "sk_sandbox_fake",
    webhookSecret: WEBHOOK_SECRET,
  };

  return new BachsAdapter(config, {
    httpClient: http,
    logger: new NoopLogger(),
    clock: new SystemClock(),
    eventBus: new InMemoryEventBus(new NoopLogger()),
    idGenerator: new UlidIdGenerator(),
    webhookVerifier: new HmacWebhookVerifier(WEBHOOK_SECRET, "sha512"),
  });
}

function productJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: "prod_1a2b3c4d5e6f7g8h",
    name: "Pro Plan",
    description: "Full access, billed monthly.",
    price: { currency: "USD", price_type: "fixed", amount: "29.00" },
    billing_cycle: { interval: "month", frequency: 1 },
    trial_period: null,
    status: "active",
    metadata: { tier: "pro" },
    created_at: "2026-07-13T14:00:00.000Z",
    updated_at: "2026-07-13T14:00:00.000Z",
    archived_at: null,
    ...overrides,
  });
}

function subscriptionJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: "sub_1a2b3c4d5e",
    customer: {
      customer_id: "cust_1a2b3c4d5e6f",
      email: "jane@example.com",
      name: "Jane Doe",
      metadata: {},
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
    metadata: {},
    ...overrides,
  });
}

function customerJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    customer_id: "cust_1a2b3c4d5e6f",
    email: "ada@example.com",
    name: "Ada Lovelace",
    phone_number: "+2348012345678",
    metadata: { tier: "vip" },
    created_at: "2026-07-13T14:00:00.000Z",
    updated_at: "2026-07-13T14:00:00.000Z",
    ...overrides,
  });
}

describe("Bachs subscription surface", () => {
  let http: MockHttpClient;
  let adapter: BachsAdapter;

  beforeEach(() => {
    http = new MockHttpClient();
    adapter = createAdapter(http);
  });

  it("reports the subscription capability", () => {
    expect(isSubscriptionProvider(adapter)).toBe(true);
  });

  describe("catalog checkouts", () => {
    const checkoutJson = JSON.stringify({
      checkout_id: "chk_1M2N3o4P5q6R7s8T",
      checkout_url: "https://checkout.bachs.io/c/Mz9wDp3sVn7QaTf",
      status: "open",
      created_at: "2026-01-24T14:30:00.000Z",
      reference: "order-pro-1",
    });

    it("builds a product cart instead of ad-hoc pricing when products are given", async () => {
      http.setResponse("POST", `${BASE_URL}/v1/checkout-sessions`, { status: 201, body: checkoutJson });

      const result = await adapter.initialize({
        amount: Money({ amount: 0, currency: "USD" }),
        reference: PaymentReference("order-pro-1"),
        customer: { kind: "new", email: "jane@example.com", name: "Jane" },
        products: [{ productId: "prod_abc123", quantity: 1 }],
      });

      expect(result.ok).toBe(true);
      const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as {
        product_cart?: unknown;
        pricing?: unknown;
      };
      expect(body.product_cart).toEqual([{ product_id: "prod_abc123", quantity: 1 }]);
      expect(body.pricing).toBeUndefined();
    });

    it("passes a pay-what-you-want amount as a decimal string", async () => {
      http.setResponse("POST", `${BASE_URL}/v1/checkout-sessions`, { status: 201, body: checkoutJson });

      await adapter.initialize({
        amount: Money({ amount: 0, currency: "USD" }),
        reference: PaymentReference("order-pwyw-1"),
        customer: { kind: "new", email: "jane@example.com" },
        products: [{ productId: "prod_custom", amount: Money({ amount: 1500, currency: "USD" }) }],
      });

      const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as {
        product_cart?: ReadonlyArray<{ amount?: string }>;
      };
      expect(body.product_cart?.[0]?.amount).toBe("15.00");
    });

    it("still uses ad-hoc pricing when no products are given", async () => {
      http.setResponse("POST", `${BASE_URL}/v1/checkout-sessions`, { status: 201, body: checkoutJson });

      await adapter.initialize({
        amount: Money({ amount: 2900, currency: "USD" }),
        reference: PaymentReference("order-oneoff-1"),
        customer: { kind: "new", email: "jane@example.com" },
      });

      const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as {
        product_cart?: unknown;
        pricing?: { amount?: string };
      };
      expect(body.product_cart).toBeUndefined();
      expect(body.pricing?.amount).toBe("29.00");
    });
  });

  describe("products", () => {
    it("lists products with a limit and maps the page", async () => {
      http.setResponse("GET", `${BASE_URL}/v1/products`, {
        status: 200,
        body: JSON.stringify({
          items: [JSON.parse(productJson()) as object],
          pagination: { limit: 20, offset: 0, total: 1, next_cursor: "cur_20", has_more: true },
        }),
      });

      const result = await adapter.listProducts({ limit: 20 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.items).toHaveLength(1);
      expect(result.value.items[0]!.price.amount).toEqual({ amount: 2900, currency: "USD" });
      expect(result.value.nextCursor).toBe("cur_20");
      expect(http.getRequests()[0]!.url).toContain("/v1/products?limit=20");
    });

    it("passes the cursor and include_archived through", async () => {
      http.setResponse("GET", `${BASE_URL}/v1/products`, {
        status: 200,
        body: JSON.stringify({ items: [], pagination: { limit: 20, offset: 0, total: 0 } }),
      });

      await adapter.listProducts({ cursor: "cur_20", includeArchived: true });

      const url = http.getRequests()[0]!.url;
      expect(url).toContain("cursor=cur_20");
      expect(url).toContain("include_archived=true");
    });

    it("creates a recurring product with decimal amounts", async () => {
      http.setResponse("POST", `${BASE_URL}/v1/products`, { status: 201, body: productJson() });

      const result = await adapter.createProduct({
        name: "Pro Plan",
        price: { priceType: "fixed", currency: "USD", amount: Money({ amount: 2900, currency: "USD" }) },
        billingCycle: RecurringCadence({ interval: "month", frequency: 1 }),
      });

      expect(result.ok).toBe(true);
      const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as {
        price?: { amount?: string };
        billing_cycle?: { interval?: string; frequency?: number };
      };
      expect(body.price?.amount).toBe("29.00");
      expect(body.billing_cycle).toEqual({ interval: "month", frequency: 1 });
    });

    it("updates, archives, and unarchives products", async () => {
      http.setResponse("PATCH", `${BASE_URL}/v1/products/prod_1`, {
        status: 200,
        body: productJson({ name: "Renamed" }),
      });
      http.setResponse("POST", `${BASE_URL}/v1/products/prod_1/archive`, {
        status: 200,
        body: productJson({ status: "archived", archived_at: "2026-08-01T00:00:00Z" }),
      });
      http.setResponse("POST", `${BASE_URL}/v1/products/prod_1/unarchive`, {
        status: 200,
        body: productJson(),
      });

      const updated = await adapter.updateProduct("prod_1", { name: "Renamed" });
      const archived = await adapter.archiveProduct("prod_1");
      const restored = await adapter.unarchiveProduct("prod_1");

      expect(updated.ok && updated.value.name).toBe("Renamed");
      expect(archived.ok && archived.value.status).toBe("archived");
      expect(restored.ok && restored.value.status).toBe("active");
    });

    it("returns a provider error when the list fails", async () => {
      http.setResponse("GET", `${BASE_URL}/v1/products`, {
        status: 403,
        body: JSON.stringify({ error_code: "FORBIDDEN", detail: "scope" }),
      });
      const result = await adapter.listProducts();
      expect(result.ok).toBe(false);
    });
  });

  describe("subscriptions", () => {
    it("pages with offset derived from the page number", async () => {
      http.setResponse("GET", `${BASE_URL}/v1/subscriptions`, {
        status: 200,
        body: JSON.stringify({
          items: [JSON.parse(subscriptionJson()) as object],
          pagination: { limit: 50, offset: 50, total: 51, has_more: false },
        }),
      });

      const result = await adapter.listSubscriptions({ page: 2, limit: 50, status: "active" });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.page).toBe(2);
      const url = http.getRequests()[0]!.url;
      expect(url).toContain("offset=50");
      expect(url).toContain("status=active");
    });

    it("fetches a subscription", async () => {
      http.setResponse("GET", `${BASE_URL}/v1/subscriptions/sub_1a2b3c4d5e`, { status: 200, body: subscriptionJson() });
      const result = await adapter.fetchSubscription("sub_1a2b3c4d5e");
      expect(result.ok && result.value.status.kind).toBe("active");
    });

    it("updates a subscription with a trial end and proration behaviour", async () => {
      http.setResponse("PATCH", `${BASE_URL}/v1/subscriptions/sub_1a2b3c4d5e`, {
        status: 200,
        body: subscriptionJson({ status: "trialing", trial_end: "2026-08-10T12:00:00Z" }),
      });

      const result = await adapter.updateSubscription("sub_1a2b3c4d5e", {
        trialEnd: new Date("2026-08-10T12:00:00Z"),
        prorationBehavior: "next_cycle",
      });

      expect(result.ok && result.value.status.kind).toBe("trialing");
      const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as {
        trial_end?: string;
        proration_behavior?: string;
      };
      expect(body.trial_end).toBe("2026-08-10T12:00:00.000Z");
      expect(body.proration_behavior).toBe("next_cycle");
    });

    it("cancels at the period end with a reason", async () => {
      http.setResponse("DELETE", `${BASE_URL}/v1/subscriptions/sub_1a2b3c4d5e`, {
        status: 200,
        body: subscriptionJson({ cancel_at_period_end: true }),
      });

      const result = await adapter.cancelSubscription("sub_1a2b3c4d5e", {
        atPeriodEnd: true,
        reason: "too expensive",
      });

      expect(result.ok && result.value.cancelAtPeriodEnd).toBe(true);
      const request = http.getRequests()[0]!;
      expect(request.method).toBe("DELETE");
      expect(JSON.parse(request.body ?? "{}")).toEqual({ cancel_at_period_end: true, reason: "too expensive" });
    });

    it("cancels immediately without a body when no options are given", async () => {
      http.setResponse("DELETE", `${BASE_URL}/v1/subscriptions/sub_1a2b3c4d5e`, {
        status: 200,
        body: subscriptionJson({ status: "canceled", canceled_at: "2026-08-01T00:00:00Z" }),
      });

      const result = await adapter.cancelSubscription("sub_1a2b3c4d5e", {});

      expect(result.ok && result.value.status.kind).toBe("canceled");
      expect(http.getRequests()[0]!.body).toBeUndefined();
    });
  });

  describe("customers and the portal", () => {
    it("lists customers with search and offset", async () => {
      http.setResponse("GET", `${BASE_URL}/v1/customers`, {
        status: 200,
        body: JSON.stringify({
          items: [
            {
              customer_id: "cust_1a2b3c4d5e6f",
              email: "ada@example.com",
              name: "Ada Lovelace",
              metadata: null,
              created_at: "2026-07-13T14:00:00.000Z",
            },
          ],
          pagination: { limit: 50, offset: 0, total: 1 },
        }),
      });

      const result = await adapter.listCustomers({ search: "ada" });

      expect(result.ok && result.value.items[0]!.email).toBe("ada@example.com");
      const url = http.getRequests()[0]!.url;
      expect(url).toContain("search=ada");
      expect(url).toContain("offset=0");
    });

    it("creates, updates, and fetches a customer", async () => {
      http.setResponse("POST", `${BASE_URL}/v1/customers`, { status: 201, body: customerJson() });
      http.setResponse("PATCH", `${BASE_URL}/v1/customers/cust_1`, { status: 200, body: customerJson({ name: "Ada L" }) });
      http.setResponse("GET", `${BASE_URL}/v1/customers/cust_1`, { status: 200, body: customerJson() });

      const created = await adapter.createCustomer({ email: "ada@example.com", name: "Ada" });
      const updated = await adapter.updateCustomer("cust_1", { name: "Ada L" });
      const fetched = await adapter.fetchCustomer("cust_1");

      expect(created.ok && created.value.name).toBe("Ada Lovelace");
      expect(updated.ok && updated.value.name).toBe("Ada L");
      expect(fetched.ok && fetched.value.phone).toBe("+2348012345678");
    });

    it("mints a portal session", async () => {
      http.setResponse("POST", `${BASE_URL}/v1/customers/cust_1/portal-sessions`, {
        status: 200,
        body: JSON.stringify({ id: "psn_9f2c4a7b1d3e", url: "https://portal.bachs.io/s/6Yc0nQpR2vX1sK7fLbA9tE" }),
      });

      const result = await adapter.createPortalSession("cust_1");

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.url).toBe("https://portal.bachs.io/s/6Yc0nQpR2vX1sK7fLbA9tE");
      expect(http.getRequests()[0]!.url).toContain("/v1/customers/cust_1/portal-sessions");
    });
  });

  it("reports malformed provider payloads as parse errors", async () => {
    http.setResponse("GET", `${BASE_URL}/v1/products`, { status: 200, body: "not-json" });
    const result = await adapter.listProducts();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toContain("Failed to parse list products response");
  });
});
