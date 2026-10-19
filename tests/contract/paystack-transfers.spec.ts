import { describe, it, expect, beforeEach } from "vitest";
import { PaystackAdapter } from "../../src/infrastructure/providers/paystack/paystack-adapter.js";
import { Money } from "../../src/domain/money/money.js";
import { ValidationError } from "../../src/errors/validation-error.js";
import type { ProviderConfig } from "../../src/application/ports/provider-factory.js";
import { HmacWebhookVerifier } from "../../src/infrastructure/webhook/hmac-webhook-verifier.js";
import { MockHttpClient } from "../../src/infrastructure/http/mock-http-client.js";
import { NoopLogger } from "../../src/infrastructure/logging/noop-logger.js";
import { SystemClock } from "../../src/infrastructure/clock/system-clock.js";
import { UlidIdGenerator } from "../../src/infrastructure/id/ulid-id-generator.js";
import { InMemoryEventBus } from "../../src/infrastructure/event-bus/in-memory-event-bus.js";

const BASE_URL = "https://api.paystack.co";
const WEBHOOK_SECRET = "whsec_test_123";
/**
 * Paystack documents transfer references as 16-50 characters of lowercase
 * letters, digits, `-` and `_`.
 */
const VALID_REFERENCE = "payout_2026_08_07_0012";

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

/** Verified against https://paystack.com/docs/api/transfer/ (Fetch Transfer sample). */
const recipientData = {
  active: true,
  createdAt: "2021-10-21T11:08:04.000Z",
  currency: "NGN",
  description: null,
  domain: "test",
  id: 19643784,
  integration: 463433,
  metadata: null,
  name: "Abbey Baker",
  recipient_code: "RCP_rjs1szi4ax5hoeo",
  type: "nuban",
  updatedAt: "2023-03-29T08:39:39.000Z",
  is_deleted: false,
  details: {
    account_number: "0123456789",
    account_name: "Abbey Baker",
    bank_code: "058",
    bank_name: "Guaranty Trust Bank",
  },
};

const transferData = {
  id: 451930323,
  integration: 463433,
  domain: "test",
  amount: 500000,
  currency: "NGN",
  source: "balance",
  reason: "Monthly payout",
  recipient: recipientData,
  status: "success",
  transfer_code: "TRF_fpmd0l8uta8upow7",
  reference: VALID_REFERENCE,
  failures: null,
  transferred_at: null,
  createdAt: "2024-02-01T08:32:21.000Z",
  updatedAt: "2024-02-01T08:34:07.000Z",
  fee_charged: 1000,
  fees_breakdown: null,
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
        data: [{ id: 1, name: "Access Bank", code: "044", currency: "NGN", active: true }],
      }),
    });

    const result = await adapter.listBankCodes({ currency: "NGN" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual([{ code: "044", name: "Access Bank", currency: "NGN" }]);
    expect(http.getRequests()[0]!.url).toContain("currency=NGN");
  });

  it("follows the bank cursor so a full bank list is not silently truncated", async () => {
    const pageTwoCursor = "YmFuazoxMDA=";
    http.on("GET", `${BASE_URL}/bank?currency=NGN&perPage=100&use_cursor=true`, {
      status: 200,
      body: JSON.stringify({
        status: true,
        message: "ok",
        data: [{ id: 1, name: "Access Bank", code: "044", currency: "NGN", active: true }],
        meta: { next: pageTwoCursor, previous: null, perPage: 100 },
      }),
    });
    // URLSearchParams percent-encodes the cursor's `=`, so the stub key has to as well.
    http.on("GET", `${BASE_URL}/bank?currency=NGN&perPage=100&use_cursor=true&next=${encodeURIComponent(pageTwoCursor)}`, {
      status: 200,
      body: JSON.stringify({
        status: true,
        message: "ok",
        data: [{ id: 2, name: "GTBank", code: "058", currency: "NGN", active: true }],
        meta: { next: null, previous: null, perPage: 100 },
      }),
    });

    const result = await adapter.listBankCodes({ currency: "NGN" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.map((bank) => bank.code)).toEqual(["044", "058"]);
    expect(
      http.getRequests().some((request) => request.url.includes(`next=${encodeURIComponent(pageTwoCursor)}`)),
    ).toBe(true);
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

  it("creates a transfer recipient with the country-specific type", async () => {
    http.on("POST", `${BASE_URL}/transferrecipient`, {
      status: 201,
      body: JSON.stringify({ status: true, message: "ok", data: recipientData }),
    });

    const result = await adapter.createRecipient({
      name: "Abbey Baker",
      accountNumber: "0123456789",
      bankCode: "058",
      currency: "NGN",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.code).toBe("RCP_rjs1szi4ax5hoeo");
    expect(result.value.accountNumber).toBe("0123456789");
    expect(result.value.createdAt.toISOString()).toBe("2021-10-21T11:08:04.000Z");

    const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as {
      type?: string;
      account_number?: string;
      bank_code?: string;
    };
    expect(body.type).toBe("nuban");
    expect(body.account_number).toBe("0123456789");
    expect(body.bank_code).toBe("058");
  });

  it("rejects a bank recipient for a currency Paystack has no bank type for", async () => {
    await expect(
      adapter.createRecipient({
        name: "Jane Doe",
        accountNumber: "0000000000",
        bankCode: "999",
        currency: "KES",
      }),
    ).rejects.toThrow(ValidationError);

    expect(http.getRequests()).toHaveLength(0);
  });

  it("initiates a transfer and resolves the beneficiary from the recipient endpoint", async () => {
    http.on("POST", `${BASE_URL}/transfer`, {
      status: 200,
      body: JSON.stringify({ status: true, message: "ok", data: { ...transferData, recipient: 19643784 } }),
    });
    http.on("GET", `${BASE_URL}/transferrecipient/RCP_rjs1szi4ax5hoeo`, {
      status: 200,
      body: JSON.stringify({ status: true, message: "ok", data: recipientData }),
    });

    const result = await adapter.initiateTransfer({
      amount: Money({ amount: 500000, currency: "NGN" }),
      currency: "NGN",
      recipientCode: "RCP_rjs1szi4ax5hoeo",
      reference: VALID_REFERENCE,
      reason: "Monthly payout",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe("451930323");
    expect(result.value.transferCode).toBe("TRF_fpmd0l8uta8upow7");
    expect(result.value.recipient.name).toBe("Abbey Baker");
    expect(result.value.recipient.accountNumber).toBe("0123456789");
    expect(result.value.fee?.amount).toBe(1000);
    expect(result.value.createdAt.toISOString()).toBe("2024-02-01T08:32:21.000Z");
    expect(Number.isNaN(result.value.status.kind === "succeeded" ? result.value.status.settledAt.getTime() : 0)).toBe(false);

    const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as {
      source?: string;
      amount?: number;
      recipient?: string;
    };
    expect(body.source).toBe("balance");
    expect(body.amount).toBe(500000);
    expect(body.recipient).toBe("RCP_rjs1szi4ax5hoeo");
  });

  it("rejects a reference shorter than the documented minimum before any request", async () => {
    await expect(
      adapter.initiateTransfer({
        amount: Money({ amount: 500000, currency: "NGN" }),
        currency: "NGN",
        recipientCode: "RCP_rjs1szi4ax5hoeo",
        reference: "payout-001",
      }),
    ).rejects.toThrow(ValidationError);

    expect(http.getRequests()).toHaveLength(0);
  });

  it("fetches a failed transfer with its reason and invalid-date-free fields", async () => {
    http.on("GET", `${BASE_URL}/transfer/451930323`, {
      status: 200,
      body: JSON.stringify({
        status: true,
        message: "ok",
        data: { ...transferData, status: "failed", reason: "Insufficient balance", transferred_at: null },
      }),
    });

    const result = await adapter.fetchTransfer("451930323");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.status.kind).toBe("failed");
    expect(result.value.failureReason).toBe("Insufficient balance");
    expect(Number.isNaN(result.value.createdAt.getTime())).toBe(false);
  });

  it("lists transfers with the recipients embedded in the payload", async () => {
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
    expect(result.value.items[0]!.recipient.code).toBe("RCP_rjs1szi4ax5hoeo");
    expect(result.value.items[0]!.recipient.accountNumber).toBe("0123456789");
    expect(result.value.items[0]!.transferCode).toBe("TRF_fpmd0l8uta8upow7");
  });

  it("propagates provider failures", async () => {
    http.on("POST", `${BASE_URL}/transfer`, { status: 500, body: "{}" });
    const result = await adapter.initiateTransfer({
      amount: Money({ amount: 500000, currency: "NGN" }),
      currency: "NGN",
      recipientCode: "RCP_rjs1szi4ax5hoeo",
      reference: VALID_REFERENCE,
    });
    expect(result.ok).toBe(false);
  });
});
