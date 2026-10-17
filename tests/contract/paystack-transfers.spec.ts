import { describe, it, expect, beforeEach } from "vitest";
import { PaystackAdapter } from "../../src/infrastructure/providers/paystack/paystack-adapter.js";
import { Money } from "../../src/domain/money/money.js";
import type { ProviderConfig } from "../../src/application/ports/provider-factory.js";
import { HmacWebhookVerifier } from "../../src/infrastructure/webhook/hmac-webhook-verifier.js";
import { MockHttpClient } from "../../src/infrastructure/http/mock-http-client.js";
import { NoopLogger } from "../../src/infrastructure/logging/noop-logger.js";
import { SystemClock } from "../../src/infrastructure/clock/system-clock.js";
import { UlidIdGenerator } from "../../src/infrastructure/id/ulid-id-generator.js";
import { InMemoryEventBus } from "../../src/infrastructure/event-bus/in-memory-event-bus.js";

const BASE_URL = "https://api.paystack.co";
const WEBHOOK_SECRET = "whsec_test_123";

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

const transferData = {
  id: 123,
  integration: 1,
  domain: "test",
  amount: 500000,
  currency: "NGN",
  source: "balance",
  reason: "Monthly payout",
  recipient: 1,
  status: "success",
  transfer_code: "TRF_abc123",
  reference: "payout-001",
  failures: null,
  transferred_at: "2026-08-07T15:00:00.000Z",
  created_at: "2026-08-07T14:30:00.000Z",
  updated_at: "2026-08-07T15:00:00.000Z",
};

describe("Paystack transfer surface", () => {
  let http: MockHttpClient;
  let adapter: PaystackAdapter;

  beforeEach(() => {
    http = new MockHttpClient();
    adapter = createAdapter(http);
  });

  it("lists bank codes for a currency", async () => {
    http.on("GET", `${BASE_URL}/bank`, {
      status: 200,
      body: JSON.stringify({
        status: true,
        message: "ok",
        data: [{ id: 1, name: "Access Bank", code: "044", currency: "NGN" }],
      }),
    });

    const result = await adapter.listBankCodes({ currency: "NGN" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual([{ code: "044", name: "Access Bank", currency: "NGN" }]);
    expect(http.getRequests()[0]!.url).toContain("currency=NGN");
  });

  it("resolves an account with its bank id", async () => {
    http.on("GET", `${BASE_URL}/bank/resolve`, {
      status: 200,
      body: JSON.stringify({
        status: true,
        message: "ok",
        data: { account_number: "0123456789", account_name: "JOHN DOE", bank_id: 1 },
      }),
    });

    const result = await adapter.resolveAccount({
      accountNumber: "0123456789",
      bankCode: "044",
      currency: "NGN",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({
      accountName: "JOHN DOE",
      accountNumber: "0123456789",
      bankId: 1,
    });
  });

  it("surfaces an unresolved account as a provider error", async () => {
    http.on("GET", `${BASE_URL}/bank/resolve`, {
      status: 200,
      body: JSON.stringify({ status: false, message: "Could not resolve account name", data: null }),
    });

    const result = await adapter.resolveAccount({
      accountNumber: "0000000000",
      bankCode: "044",
      currency: "NGN",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toContain("Could not resolve");
    expect(result.error.httpStatus).toBe(422);
  });

  it("creates a transfer recipient", async () => {
    http.on("POST", `${BASE_URL}/transferrecipient`, {
      status: 201,
      body: JSON.stringify({
        status: true,
        message: "ok",
        data: {
          id: 1,
          name: "John Doe",
          type: "nuban",
          currency: "NGN",
          metadata: null,
          domain: "test",
          details: {
            account_number: "0123456789",
            account_name: "JOHN DOE",
            bank_code: "044",
            bank_name: "Access Bank",
          },
          active: true,
          is_deleted: false,
          created_at: "2026-08-07T14:30:00.000Z",
          updated_at: "2026-08-07T14:30:00.000Z",
          recipient_code: "RCP_abc123",
        },
      }),
    });

    const result = await adapter.createRecipient({
      name: "John Doe",
      accountNumber: "0123456789",
      bankCode: "044",
      currency: "NGN",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.code).toBe("RCP_abc123");
    expect(result.value.accountNumber).toBe("0123456789");

    const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as {
      type?: string;
      account_number?: string;
      bank_code?: string;
    };
    expect(body.type).toBe("nuban");
    expect(body.account_number).toBe("0123456789");
    expect(body.bank_code).toBe("044");
  });

  it("initiates a transfer from the balance", async () => {
    http.on("POST", `${BASE_URL}/transfer`, {
      status: 200,
      body: JSON.stringify({ status: true, message: "ok", data: transferData }),
    });

    const result = await adapter.initiateTransfer({
      amount: Money({ amount: 500000, currency: "NGN" }),
      currency: "NGN",
      recipientCode: "RCP_abc123",
      reference: "payout-001",
      reason: "Monthly payout",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe("123");
    expect(result.value.transferCode).toBe("TRF_abc123");
    expect(result.value.status).toEqual({ kind: "succeeded", settledAt: new Date("2026-08-07T15:00:00.000Z") });

    const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as {
      source?: string;
      amount?: number;
      recipient?: string;
    };
    expect(body.source).toBe("balance");
    expect(body.amount).toBe(500000);
    expect(body.recipient).toBe("RCP_abc123");
  });

  it("fetches a failed transfer with its reason", async () => {
    http.on("GET", `${BASE_URL}/transfer/123`, {
      status: 200,
      body: JSON.stringify({
        status: true,
        message: "ok",
        data: { ...transferData, status: "failed", reason: "Insufficient balance", transferred_at: null },
      }),
    });

    const result = await adapter.fetchTransfer("123");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.status.kind).toBe("failed");
    expect(result.value.failureReason).toBe("Insufficient balance");
  });

  it("lists transfers with pagination and a stubbed recipient", async () => {
    http.on("GET", `${BASE_URL}/transfer`, {
      status: 200,
      body: JSON.stringify({
        status: true,
        message: "ok",
        data: [transferData],
        meta: { total: 1, skipped: 0, perPage: 50, page: 1, pageCount: 1 },
      }),
    });

    const result = await adapter.listTransfers({ page: 1, perPage: 50 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.total).toBe(1);
    expect(result.value.page).toBe(1);
    expect(result.value.items[0]!.recipient.code).toBe("1");
    expect(result.value.items[0]!.transferCode).toBe("TRF_abc123");
  });

  it("propagates provider failures", async () => {
    http.on("POST", `${BASE_URL}/transfer`, { status: 500, body: "{}" });
    const result = await adapter.initiateTransfer({
      amount: Money({ amount: 500000, currency: "NGN" }),
      currency: "NGN",
      recipientCode: "RCP_abc123",
      reference: "payout-001",
    });
    expect(result.ok).toBe(false);
  });
});
