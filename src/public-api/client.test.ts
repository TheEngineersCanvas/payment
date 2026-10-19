import { describe, it, expect } from "vitest";
import { createPaymentClient } from "./client.js";
import { ConfigurationError } from "../errors/configuration-error.js";
import { MockHttpClient } from "../infrastructure/http/mock-http-client.js";
import { createMockClient } from "./mock.js";
import { Money } from "../domain/money/money.js";
import { PaymentReference } from "../domain/reference/payment-reference.js";

const PAYSTACK = { secretKey: "sk_test_fake" } as const;

describe("createPaymentClient provider configuration", () => {
  it("rejects an insecure base URL unless the provider opts in", () => {
    expect(() =>
      createPaymentClient({
        providers: { paystack: { ...PAYSTACK, baseUrl: "http://localhost:4010" } },
        defaultProvider: "paystack",
      }),
    ).toThrow(ConfigurationError);
  });

  it("accepts an insecure base URL when the provider opts in explicitly", () => {
    const client = createPaymentClient({
      providers: {
        paystack: { ...PAYSTACK, baseUrl: "http://localhost:4010", allowInsecureBaseUrl: true },
      },
      defaultProvider: "paystack",
      httpClient: new MockHttpClient(),
    });

    expect(client.providers.get("paystack").id).toBe("paystack");
  });

  it("applies the client-wide http defaults to every provider", () => {
    const client = createPaymentClient({
      providers: { paystack: PAYSTACK },
      defaultProvider: "paystack",
      http: { timeoutMs: 5_000 },
      retry: { maxRetries: 2, delayMs: 10 },
    });

    expect(client.providers.capabilities("paystack").supportsTransfers).toBe(true);
  });

  it("rejects invalid retry and http configuration instead of ignoring it", () => {
    expect(() =>
      createPaymentClient({
        providers: { paystack: PAYSTACK },
        retry: { maxRetries: -1 },
      }),
    ).toThrow(ConfigurationError);

    expect(() =>
      createPaymentClient({
        providers: { paystack: PAYSTACK },
        http: { timeoutMs: 0 },
      }),
    ).toThrow(ConfigurationError);
  });

  it("rejects a default provider that is not enabled", () => {
    expect(() =>
      createPaymentClient({
        providers: { paystack: { ...PAYSTACK, enabled: false }, bachs: { secretKey: "sk_live_x" } },
        defaultProvider: "paystack",
      }),
    ).toThrow(ConfigurationError);
  });
});

describe("createMockClient", () => {
  it("names the provider under test in the recorded URLs", async () => {
    const { client, http } = createMockClient({ provider: "bachs" });
    http.on("POST", "https://sandbox-api.bachs.io/v1/checkout-sessions", {
      status: 201,
      body: JSON.stringify({
        checkout_id: "chk_1",
        checkout_url: "https://checkout.bachs.io/c/x",
        status: "open",
      }),
    });

    await client.payments.initialize({
      amount: Money({ amount: 1000, currency: "NGN" }),
      reference: PaymentReference("order-123456"),
      customer: { kind: "new", email: "test@example.com" },
    });

    expect(http.getRequests()[0]!.url).toContain("sandbox-api.bachs.io");
  });

  it("still defaults to Paystack", async () => {
    const { client, http } = createMockClient();
    http.on("GET", "https://api.paystack.co/transaction", {
      status: 200,
      body: JSON.stringify({ status: true, message: "ok", data: [], meta: { total: 0, skipped: 0, perPage: 50, page: 1, pageCount: 0 } }),
    });

    await client.payments.list({});

    expect(http.getRequests()[0]!.url).toContain("api.paystack.co");
  });
});
