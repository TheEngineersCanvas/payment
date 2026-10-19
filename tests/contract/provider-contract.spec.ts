import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHmac } from "node:crypto";

import { PaystackAdapter } from "../../src/infrastructure/providers/paystack/paystack-adapter.js";
import { Money } from "../../src/domain/money/money.js";
import { PaymentReference } from "../../src/domain/reference/payment-reference.js";
import type { PaymentRequest } from "../../src/domain/payment/payment-request.js";
import type { ProviderConfig } from "../../src/application/ports/provider-factory.js";
import { HmacWebhookVerifier } from "../../src/infrastructure/webhook/hmac-webhook-verifier.js";
import { MockHttpClient } from "../../src/infrastructure/http/mock-http-client.js";
import { NoopLogger } from "../../src/infrastructure/logging/noop-logger.js";
import { SystemClock } from "../../src/infrastructure/clock/system-clock.js";
import { UlidIdGenerator } from "../../src/infrastructure/id/ulid-id-generator.js";
import { InMemoryEventBus } from "../../src/infrastructure/event-bus/in-memory-event-bus.js";

const WEBHOOK_SECRET = "whsec_test_123";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string): string {
  return readFileSync(join(__dirname, "..", "fixtures", name), "utf-8");
}

function createAdapter(http: MockHttpClient): PaystackAdapter {
  const config: ProviderConfig = {
    secretKey: "sk_test_fake",
    webhookSecret: WEBHOOK_SECRET,
  };

  return new PaystackAdapter(config, {
    httpClient: http,
    logger: new NoopLogger(),
    clock: new SystemClock(),
    eventBus: new InMemoryEventBus(new NoopLogger()),
    idGenerator: new UlidIdGenerator(),
    webhookVerifier: new HmacWebhookVerifier(WEBHOOK_SECRET, "sha512"),
  });
}

/** `PaymentRequest` is a discriminated union, so overrides apply to the one-off shape. */
type OneOffPaymentRequest = Extract<PaymentRequest, { amount: Money }>;

function createBaseRequest(overrides?: Partial<OneOffPaymentRequest>): OneOffPaymentRequest {
  return {
    amount: Money({ amount: 5000000, currency: "NGN" }),
    reference: PaymentReference("order-9001"),
    customer: { kind: "new", email: "test@example.com" },
    ...overrides,
  };
}

describe("Provider contract — Paystack", () => {
  let http: MockHttpClient;
  let adapter: PaystackAdapter;

  beforeEach(() => {
    http = new MockHttpClient();
    adapter = createAdapter(http);
  });

  describe("initialize", () => {
    it("returns a Payment with authorizationUrl", async () => {
      http.on("POST", "https://api.paystack.co/transaction/initialize", {
        status: 200,
        body: loadFixture("paystack-initialize.json"),
      });

      const result = await adapter.initialize(createBaseRequest());

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.status.kind).toBe("initialized");
        expect(result.value.authorizationUrl).toBe("https://checkout.paystack.com/0peioxfhpn");
        expect(result.value.reference).toBe("order-9001");
        expect(result.value.amount?.amount).toBe(5000000);
        expect(result.value.amount?.currency).toBe("NGN");
      }
    });

    it("returns error when provider fails", async () => {
      http.on("POST", "https://api.paystack.co/transaction/initialize", {
        status: 500,
        body: '{"error": "server error"}',
      });

      const result = await adapter.initialize(createBaseRequest());
      expect(result.ok).toBe(false);
    });

    it("rejects catalog checkouts it cannot serve", async () => {
      const result = await adapter.initialize({
        reference: PaymentReference("order-9001"),
        customer: { kind: "new", email: "test@example.com" },
        products: [{ productId: "prod_abc123", quantity: 1 }],
      });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe("UNSUPPORTED");
      expect(http.getRequests()).toHaveLength(0);
    });

    it("rejects an existing-customer checkout with local guidance", async () => {
      const result = await adapter.initialize(
        createBaseRequest({ customer: { kind: "existing", providerCustomerId: "CUS_123" } }),
      );

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe("VALIDATION");
      expect(result.error.message).toContain("email");
      expect(http.getRequests()).toHaveLength(0);
    });
  });

  describe("verify", () => {
    it("returns a Payment with success status", async () => {
      http.on("GET", "https://api.paystack.co/transaction/verify/order-9001", {
        status: 200,
        body: loadFixture("paystack-verify.json"),
      });

      const result = await adapter.verify(PaymentReference("order-9001"));

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.status.kind).toBe("success");
        expect(result.value.id).toBe("3811142484");
      }
    });
  });

  describe("fetch", () => {
    it("returns a Payment by id", async () => {
      http.on("GET", "https://api.paystack.co/transaction/3811142484", {
        status: 200,
        body: loadFixture("paystack-verify.json"),
      });

      const result = await adapter.fetch("3811142484");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("3811142484");
      }
    });
  });

  describe("list", () => {
    it("returns a paginated list of Payments", async () => {
      http.on("GET", "https://api.paystack.co/transaction", {
        status: 200,
        body: loadFixture("paystack-list.json"),
      });

      const result = await adapter.list({ page: 1, perPage: 50 });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.items).toHaveLength(2);
        expect(result.value.total).toBe(2);
        expect(result.value.page).toBe(1);
        expect(result.value.items[0]?.status.kind).toBe("success");
        expect(result.value.items[1]?.status.kind).toBe("abandoned");
      }
    });
  });

  describe("capabilities", () => {
    it("returns Paystack capabilities", () => {
      expect(adapter.capabilities.supportsAuthorizationUrl).toBe(true);
      expect(adapter.capabilities.supportsWebhooks).toBe(true);
      expect(adapter.capabilities.supportsPartialRefund).toBe(true);
      expect(adapter.capabilities.supportedCurrencies).toContain("NGN");
      expect(adapter.capabilities.supportedChannels).toContain("card");
    });
  });

  describe("health", () => {
    it("returns healthy when reachable", async () => {
      http.on("GET", "https://api.paystack.co/transaction", {
        status: 200,
        body: '{"status":true}',
      });

      const result = await adapter.health();
      expect(result.healthy).toBe(true);
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    });
  });

  describe("refund", () => {
    it("returns a RefundResult on success", async () => {
      http.on("POST", "https://api.paystack.co/refund", {
        status: 200,
        body: loadFixture("paystack-refund.json"),
      });

      const result = await adapter.refund({
        paymentId: "3811142484",
        amount: Money({ amount: 5000000, currency: "NGN" }),
        reason: "Customer request",
        reference: "corr-xyz",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.status).toBe("succeeded");
        expect(result.value.id).toBe("500");
        expect(result.value.paymentId).toBe("3811142484");
      }
    });

    it("returns error when provider fails", async () => {
      http.on("POST", "https://api.paystack.co/refund", {
        status: 500,
        body: '{"error": "server error"}',
      });

      const result = await adapter.refund({
        paymentId: "3811142484",
        reason: "test",
        reference: "corr-xyz",
      });

      expect(result.ok).toBe(false);
    });
  });

  describe("fetchRefund", () => {
    it("returns a RefundResult on success", async () => {
      // The GET shape is not the POST shape: `transaction` is a numeric id on
      // Fetch Refund and an object on Create Refund. Using the create fixture
      // here is what let `paymentId: "undefined"` ship.
      http.on("GET", "https://api.paystack.co/refund/1", {
        status: 200,
        body: loadFixture("paystack-refund-fetch.json"),
      });

      const result = await adapter.fetchRefund!("1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.status).toBe("succeeded");
        expect(result.value.id).toBe("1");
        expect(result.value.paymentId).toBe("1641");
        expect(result.value.amount).toEqual({ amount: 500000, currency: "NGN" });
        expect(Number.isNaN(result.value.createdAt.getTime())).toBe(false);
      }
    });

    it("returns error when refund not found", async () => {
      http.on("GET", "https://api.paystack.co/refund/999", {
        status: 404,
        body: '{"status": false, "message": "Refund not found"}',
      });

      const result = await adapter.fetchRefund!("999");

      expect(result.ok).toBe(false);
    });
  });

  describe("parseWebhook", () => {
    it("returns WebhookEvent for valid charge.success", async () => {
      const rawBody = loadFixture("paystack-webhook.json");
      const signature = createHmac("sha512", WEBHOOK_SECRET).update(rawBody).digest("hex");

      const result = await adapter.parseWebhook(
        { "x-paystack-signature": signature },
        rawBody,
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.type).toBe("payment.succeeded");
        expect(result.value.originalType).toBe("charge.success");
        expect(result.value.provider).toBe("paystack");
      }
    });

    it("returns error for bad signature", async () => {
      const result = await adapter.parseWebhook(
        { "x-paystack-signature": "bad-signature" },
        loadFixture("paystack-webhook.json"),
      );

      expect(result.ok).toBe(false);
    });

    it("returns error for missing signature header and no fallback", async () => {
      const result = await adapter.parseWebhook(
        {},
        loadFixture("paystack-webhook.json"),
      );

      expect(result.ok).toBe(false);
    });

    it("accepts the signature as a fallback when the caller extracted it already", async () => {
      const rawBody = loadFixture("paystack-webhook.json");
      const signature = createHmac("sha512", WEBHOOK_SECRET).update(rawBody).digest("hex");

      const result = await adapter.parseWebhook({}, rawBody, signature);

      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.type).toBe("payment.succeeded");
    });

    it("prefers the header over the fallback", async () => {
      const rawBody = loadFixture("paystack-webhook.json");
      const signature = createHmac("sha512", WEBHOOK_SECRET).update(rawBody).digest("hex");

      const result = await adapter.parseWebhook(
        { "x-paystack-signature": signature },
        rawBody,
        "bad-signature",
      );

      expect(result.ok).toBe(true);
    });
  });
});
