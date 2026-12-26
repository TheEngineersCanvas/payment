import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHmac } from "node:crypto";

import { BachsAdapter } from "../../src/infrastructure/providers/bachs/bachs-adapter.js";
import { Money } from "../../src/domain/money/money.js";
import { PaymentReference } from "../../src/domain/reference/payment-reference.js";
import type { PaymentRequest } from "../../src/domain/payment/payment-request.js";
import type { ProviderConfig } from "../../src/application/ports/provider-factory.js";
import { ValidationError } from "../../src/errors/validation-error.js";
import { ErrorCode } from "../../src/errors/error-codes.js";
import { HmacWebhookVerifier } from "../../src/infrastructure/webhook/hmac-webhook-verifier.js";
import { MockHttpClient } from "../../src/infrastructure/http/mock-http-client.js";
import { NoopLogger } from "../../src/infrastructure/logging/noop-logger.js";
import { SystemClock } from "../../src/infrastructure/clock/system-clock.js";
import { UlidIdGenerator } from "../../src/infrastructure/id/ulid-id-generator.js";
import { InMemoryEventBus } from "../../src/infrastructure/event-bus/in-memory-event-bus.js";

const WEBHOOK_SECRET = "whsec_test_123";
const BASE_URL = "https://sandbox-api.bachs.io";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string): string {
  return readFileSync(join(__dirname, "..", "fixtures", name), "utf-8");
}

function createAdapter(http: MockHttpClient): BachsAdapter {
  const config: ProviderConfig = {
    // A sandbox key must route to the sandbox host without extra configuration.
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

/** `PaymentRequest` is a discriminated union, so overrides apply to the one-off shape. */
type OneOffPaymentRequest = Extract<PaymentRequest, { amount: Money }>;

function createBaseRequest(overrides?: Partial<OneOffPaymentRequest>): OneOffPaymentRequest {
  return {
    amount: Money({ amount: 7500000, currency: "NGN" }),
    reference: PaymentReference("order-9001"),
    customer: { kind: "new", email: "test@example.com" },
    callbackUrl: "https://example.com/success",
    ...overrides,
  };
}

describe("Provider contract — Bachs", () => {
  let http: MockHttpClient;
  let adapter: BachsAdapter;

  beforeEach(() => {
    http = new MockHttpClient();
    adapter = createAdapter(http);
  });

  describe("initialize", () => {
    it("creates a checkout session and returns an initialized Payment", async () => {
      http.on("POST", `${BASE_URL}/v1/checkout-sessions`, {
        status: 201,
        body: loadFixture("bachs-checkout-create.json"),
      });

      const result = await adapter.initialize(createBaseRequest());

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.status.kind).toBe("initialized");
      expect(result.value.authorizationUrl).toBe("https://checkout.bachs.io/c/Mz9wDp3sVn7QaTf");
      expect(result.value.id).toBe("chk_1M2N3o4P5q6R7s8T");
      expect(result.value.reference).toBe("order-9001");
      expect(result.value.amount).toEqual({ amount: 7500000, currency: "NGN" });
    });

    it("sends the amount as a decimal string, never minor units", async () => {
      http.on("POST", `${BASE_URL}/v1/checkout-sessions`, {
        status: 201,
        body: loadFixture("bachs-checkout-create.json"),
      });

      await adapter.initialize(createBaseRequest());

      const [request] = http.getRequests();
      expect(request).toBeDefined();
      const body = JSON.parse(request!.body ?? "{}") as {
        pricing?: { amount?: string; currency?: string; price_type?: string };
        reference?: string;
        success_url?: string;
        payment_method_types?: ReadonlyArray<string>;
      };
      expect(body.pricing).toEqual({ currency: "NGN", amount: "75000.00", price_type: "fixed" });
      expect(body.reference).toBe("order-9001");
      expect(body.success_url).toBe("https://example.com/success");
      expect(body.payment_method_types).toBeUndefined();
    });

    it("sends NGN_OPAY only when OPay alone is requested", async () => {
      http.on("POST", `${BASE_URL}/v1/checkout-sessions`, {
        status: 201,
        body: loadFixture("bachs-checkout-create.json"),
      });

      const result = await adapter.initialize(createBaseRequest({ channels: ["opay"] }));

      expect(result.ok).toBe(true);
      const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as {
        payment_method_types?: ReadonlyArray<string>;
      };
      expect(body.payment_method_types).toEqual(["NGN_OPAY"]);
    });

    it("combines explicitly requested OPay and bank transfer corridors", async () => {
      http.on("POST", `${BASE_URL}/v1/checkout-sessions`, {
        status: 201,
        body: loadFixture("bachs-checkout-create.json"),
      });

      const result = await adapter.initialize(
        createBaseRequest({ channels: ["opay", "bank_transfer"] }),
      );

      expect(result.ok).toBe(true);
      const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as {
        payment_method_types?: ReadonlyArray<string>;
      };
      expect(body.payment_method_types).toEqual(["NGN_OPAY", "NGN_BANK_TRANSFER"]);
    });

    it("fails closed for OPay on a non-NGN checkout without calling Bachs", async () => {
      const result = await adapter.initialize(
        createBaseRequest({
          amount: Money({ amount: 5000, currency: "USD" }),
          channels: ["opay", "card"],
        }),
      );

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.code).toBe(ErrorCode.VALIDATION);
      expect(result.error.meta).toMatchObject({
        channel: "opay",
        reason: "opay_requires_ngn",
        currency: "USD",
      });
      expect(http.getRequests()).toHaveLength(0);
    });

    it("fails closed for OPay on a catalog checkout without an amount currency", async () => {
      const result = await adapter.initialize({
        products: [{ productId: "prod_123", quantity: 1 }],
        reference: PaymentReference("order-cart-opay"),
        customer: { kind: "new", email: "test@example.com" },
        channels: ["opay"],
      });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.code).toBe(ErrorCode.VALIDATION);
      expect(result.error.meta).toMatchObject({
        channel: "opay",
        reason: "opay_requires_amount_currency",
      });
      expect(http.getRequests()).toHaveLength(0);
    });

    it("returns an error when the provider fails", async () => {
      http.on("POST", `${BASE_URL}/v1/checkout-sessions`, {
        status: 500,
        body: JSON.stringify({ error_code: "INTERNAL_SERVER_ERROR", detail: "boom" }),
      });

      const result = await adapter.initialize(createBaseRequest());
      expect(result.ok).toBe(false);
    });
  });

  describe("verify", () => {
    it("verifies a checkout id and prefers the embedded charge", async () => {
      http.on("GET", `${BASE_URL}/v1/checkout-sessions/chk_1M2N3o4P5q6R7s8T`, {
        status: 200,
        body: loadFixture("bachs-checkout-get.json"),
      });

      const result = await adapter.verify(PaymentReference("chk_1M2N3o4P5q6R7s8T"));

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.status.kind).toBe("success");
      expect(result.value.id).toBe("ch_1a2b3c4d5e6f");
      expect(result.value.amount).toEqual({ amount: 7500000, currency: "NGN" });
      expect(result.value.fees).toEqual({ amount: 112500, currency: "NGN" });
    });

    it("verifies a payment id", async () => {
      http.on("GET", `${BASE_URL}/v1/payments/ch_1a2b3c4d5e6f`, {
        status: 200,
        body: loadFixture("bachs-payment-get.json"),
      });

      const result = await adapter.verify(PaymentReference("ch_1a2b3c4d5e6f"));

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.status.kind).toBe("success");
      expect(result.value.customer.email).toBe("jane@example.com");
    });

    it("rejects an app-owned reference with a clear error and no HTTP call", async () => {
      const result = await adapter.verify(PaymentReference("order_123456"));

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.message).toContain("checkout id");
      expect(http.getRequests()).toHaveLength(0);
    });

    it("maps NGN_OPAY from a checkout session to the opay channel", async () => {
      const session = JSON.parse(loadFixture("bachs-checkout-get.json")) as Record<string, unknown>;
      delete session["charge"];
      session["payment_method"] = "NGN_OPAY";
      http.on("GET", `${BASE_URL}/v1/checkout-sessions/chk_1M2N3o4P5q6R7s8T`, {
        status: 200,
        body: JSON.stringify(session),
      });

      const result = await adapter.verify(PaymentReference("chk_1M2N3o4P5q6R7s8T"));

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.channel).toBe("opay");
    });

    it("returns an error when the checkout does not exist", async () => {
      http.on("GET", `${BASE_URL}/v1/checkout-sessions/chk_missing`, {
        status: 404,
        body: JSON.stringify({ error_code: "NOT_FOUND", detail: "Checkout not found" }),
      });

      const result = await adapter.verify(PaymentReference("chk_missing0000"));
      expect(result.ok).toBe(false);
    });
  });

  describe("fetch", () => {
    it("returns a Payment by id", async () => {
      http.on("GET", `${BASE_URL}/v1/payments/ch_1a2b3c4d5e6f`, {
        status: 200,
        body: loadFixture("bachs-payment-get.json"),
      });

      const result = await adapter.fetch("ch_1a2b3c4d5e6f");

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.id).toBe("ch_1a2b3c4d5e6f");
      expect(result.value.metadata["order_id"]).toBe("ORD-9001");
    });

    it("maps OPAY from a retrieved payment to the opay channel", async () => {
      const payment = JSON.parse(loadFixture("bachs-payment-get.json")) as Record<string, unknown>;
      payment["payment_method"] = "OPAY";
      http.on("GET", `${BASE_URL}/v1/payments/ch_1a2b3c4d5e6f`, {
        status: 200,
        body: JSON.stringify(payment),
      });

      const result = await adapter.fetch("ch_1a2b3c4d5e6f");

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.channel).toBe("opay");
    });
  });

  describe("list", () => {
    it("returns a paginated list of payments with a next cursor", async () => {
      http.on("GET", `${BASE_URL}/v1/payments`, {
        status: 200,
        body: loadFixture("bachs-payment-list.json"),
      });

      const result = await adapter.list({ page: 1, perPage: 50 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.items).toHaveLength(2);
      expect(result.value.total).toBe(52);
      expect(result.value.page).toBe(1);
      expect(result.value.perPage).toBe(50);
      expect(result.value.nextCursor).toBe("cur_2");
      expect(result.value.items[0]!.status.kind).toBe("success");
      expect(result.value.items[1]!.status.kind).toBe("failed");
    });

    it("maps an ngn_opay list-item object to the opay channel", async () => {
      const list = JSON.parse(loadFixture("bachs-payment-list.json")) as {
        items: Array<Record<string, unknown>>;
      };
      list.items[0]!["payment_method"] = { type: "ngn_opay" };
      http.on("GET", `${BASE_URL}/v1/payments`, {
        status: 200,
        body: JSON.stringify(list),
      });

      const result = await adapter.list();

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.items[0]!.channel).toBe("opay");
    });

    it("passes a cursor through instead of an offset", async () => {
      http.on("GET", `${BASE_URL}/v1/payments`, {
        status: 200,
        body: loadFixture("bachs-payment-list.json"),
      });

      await adapter.list({ cursor: "cur_2" });

      const [request] = http.getRequests();
      expect(request!.url).toContain("cursor=cur_2");
      expect(request!.url).not.toContain("offset=");
    });
  });

  describe("capabilities", () => {
    it("declares Bachs capabilities", () => {
      expect(adapter.capabilities.supportsAuthorizationUrl).toBe(true);
      expect(adapter.capabilities.supportsWebhooks).toBe(true);
      expect(adapter.capabilities.supportsPartialRefund).toBe(true);
      expect(adapter.capabilities.supportsRecurring).toBe(true);
      expect(adapter.capabilities.supportsTransfers).toBe(true);
      expect(adapter.capabilities.supportedCurrencies).toContain("NGN");
      expect(adapter.capabilities.supportedChannels).toContain("card");
      expect(adapter.capabilities.supportedChannels).toContain("mobile_money");
      expect(adapter.capabilities.supportedChannels).toContain("opay");
    });
  });

  describe("health", () => {
    it("returns healthy when reachable", async () => {
      http.on("GET", `${BASE_URL}/v1/payments`, {
        status: 200,
        body: loadFixture("bachs-payment-list.json"),
      });

      const health = await adapter.health();
      expect(health.healthy).toBe(true);
      expect(health.latencyMs).toBeGreaterThanOrEqual(0);
    });
  });

  describe("refund", () => {
    it("reads the charge first, then creates an asynchronous refund", async () => {
      http.on("GET", `${BASE_URL}/v1/payments/ch_1a2b3c4d5e6f`, {
        status: 200,
        body: loadFixture("bachs-payment-get.json"),
      });
      http.on("GET", `${BASE_URL}/v1/payments/charges/ch_1a2b3c4d5e6f`, {
        status: 200,
        body: JSON.stringify({
          charge_id: "ch_1a2b3c4d5e6f",
          status: "succeeded",
          amount: "75000.00",
          currency: "NGN",
          settlement_currency: "NGN",
          settlement_amount: "74250.00",
        }),
      });
      http.on("POST", `${BASE_URL}/v1/refunds`, {
        status: 201,
        body: loadFixture("bachs-refund-create.json"),
      });

      const result = await adapter.refund({
        paymentId: "ch_1a2b3c4d5e6f",
        amount: Money({ amount: 250000, currency: "NGN" }),
        reason: "Customer requested cancellation",
        reference: "refund_9876",
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.status).toBe("processing");
      expect(result.value.id).toBe("rfnd_4b9c2e7a1d35a0f81c62");
      expect(result.value.paymentId).toBe("ch_1a2b3c4d5e6f");
      expect(result.value.amount).toEqual({ amount: 250000, currency: "NGN" });

      const refundRequest = http.getRequests().find((request) => request.method === "POST");
      const body = JSON.parse(refundRequest!.body ?? "{}") as { amount?: string; charge_id?: string };
      expect(body.charge_id).toBe("ch_1a2b3c4d5e6f");
      expect(body.amount).toBe("2500.00");
    });

    it("rejects a refund sized in a currency other than the settlement currency", async () => {
      http.on("GET", `${BASE_URL}/v1/payments/ch_1a2b3c4d5e6f`, {
        status: 200,
        body: loadFixture("bachs-payment-get.json"),
      });
      http.on("GET", `${BASE_URL}/v1/payments/charges/ch_1a2b3c4d5e6f`, {
        status: 200,
        body: JSON.stringify({
          charge_id: "ch_1a2b3c4d5e6f",
          status: "succeeded",
          currency: "GHS",
          settlement_currency: "USD",
          settlement_amount: "50.00",
        }),
      });

      const result = await adapter.refund({
        paymentId: "ch_1a2b3c4d5e6f",
        amount: Money({ amount: 250000, currency: "GHS" }),
        reason: "Customer requested cancellation",
        reference: "refund_9876",
      });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.message).toContain("USD");
      expect(http.getRequests().some((request) => request.method === "POST")).toBe(false);
    });

    it("refuses to refund a charge Bachs reports as not refundable", async () => {
      http.on("GET", `${BASE_URL}/v1/payments/ch_1a2b3c4d5e6f`, {
        status: 200,
        body: JSON.stringify({
          ...JSON.parse(loadFixture("bachs-payment-get.json")) as object,
          is_refundable: false,
        }),
      });

      const result = await adapter.refund({
        paymentId: "ch_1a2b3c4d5e6f",
        reason: "Customer requested cancellation",
        reference: "refund_9876",
      });

      expect(result.ok).toBe(false);
      expect(http.getRequests().some((request) => request.method === "POST")).toBe(false);
    });

    it("returns an error when the charge cannot be read", async () => {
      http.on("GET", `${BASE_URL}/v1/payments/ch_missing0000`, {
        status: 404,
        body: JSON.stringify({ error_code: "NOT_FOUND", detail: "Payment not found" }),
      });

      const result = await adapter.refund({
        paymentId: "ch_missing0000",
        reason: "Customer requested cancellation",
        reference: "refund_9876",
      });

      expect(result.ok).toBe(false);
    });
  });

  describe("fetchRefund", () => {
    it("returns a settled refund", async () => {
      http.on("GET", `${BASE_URL}/v1/refunds/rfnd_4b9c2e7a1d35a0f81c62`, {
        status: 200,
        body: loadFixture("bachs-refund-get.json"),
      });
      http.on("GET", `${BASE_URL}/v1/payments/charges/ch_1a2b3c4d5e6f`, {
        status: 200,
        body: JSON.stringify({
          charge_id: "ch_1a2b3c4d5e6f",
          status: "succeeded",
          currency: "NGN",
          settlement_currency: "NGN",
          settlement_amount: "75000.00",
        }),
      });

      const result = await adapter.fetchRefund("rfnd_4b9c2e7a1d35a0f81c62");

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.status).toBe("succeeded");
      expect(result.value.amount).toEqual({ amount: 7500000, currency: "NGN" });
      expect(result.value.completedAt).toEqual(new Date("2026-04-27T12:30:00Z"));
    });

    it("returns an error when the refund does not exist", async () => {
      http.on("GET", `${BASE_URL}/v1/refunds/rfnd_missing`, {
        status: 404,
        body: JSON.stringify({ error_code: "NOT_FOUND", detail: "Refund not found" }),
      });

      const result = await adapter.fetchRefund("rfnd_missing000");
      expect(result.ok).toBe(false);
    });
  });

  describe("parseWebhook", () => {
    it("returns a WebhookEvent for a valid collection.succeeded delivery", async () => {
      const body = loadFixture("bachs-webhook-collection-succeeded.json");
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac("sha256", WEBHOOK_SECRET)
        .update(`${timestamp}.${body}`, "utf8")
        .digest("hex");

      const result = await adapter.parseWebhook(
        {
          "x-bachs-timestamp": String(timestamp),
          "x-bachs-signature": signature,
          "x-bachs-signature-v2": `t=${timestamp},v1=${signature}`,
        },
        body,
      );

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.type).toBe("payment.succeeded");
      expect(result.value.originalType).toBe("collection.succeeded");
      expect(result.value.provider).toBe("bachs");
      // Compare against the fixture rather than a literal so refreshing the
      // captured payload does not require editing the test.
      const expected = JSON.parse(body) as { data: { charge_id: string } };
      expect(result.value.payload["charge_id"]).toBe(expected.data.charge_id);
    });

    it("returns an error for a bad signature", async () => {
      const body = loadFixture("bachs-webhook-collection-succeeded.json");
      const timestamp = Math.floor(Date.now() / 1000);

      const result = await adapter.parseWebhook(
        { "x-bachs-signature-v2": `t=${timestamp},v1=${"0".repeat(64)}` },
        body,
      );

      expect(result.ok).toBe(false);
    });

    it("returns an error for missing signature headers", async () => {
      const body = loadFixture("bachs-webhook-collection-succeeded.json");
      const result = await adapter.parseWebhook({}, body);
      expect(result.ok).toBe(false);
    });

    it("requires the signing secret rather than falling back to the API key", async () => {
      const adapterWithoutSecret = new BachsAdapter(
        { secretKey: "sk_sandbox_fake" },
        {
          httpClient: http,
          logger: new NoopLogger(),
          clock: new SystemClock(),
          eventBus: new InMemoryEventBus(new NoopLogger()),
          idGenerator: new UlidIdGenerator(),
          webhookVerifier: new HmacWebhookVerifier(WEBHOOK_SECRET, "sha512"),
        },
      );

      const result = await adapterWithoutSecret.parseWebhook({}, "{}");
      expect(result.ok).toBe(false);
    });
  });
});
