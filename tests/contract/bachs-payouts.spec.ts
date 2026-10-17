import { describe, it, expect, beforeEach } from "vitest";
import { BachsAdapter } from "../../src/infrastructure/providers/bachs/bachs-adapter.js";
import { Money } from "../../src/domain/money/money.js";
import { ValidationError } from "../../src/errors/validation-error.js";
import type { ProviderConfig } from "../../src/application/ports/provider-factory.js";
import { HmacWebhookVerifier } from "../../src/infrastructure/webhook/hmac-webhook-verifier.js";
import { MockHttpClient } from "../../src/infrastructure/http/mock-http-client.js";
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

function payoutJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: "pay_4Xr9dLc0mNv7Kq2B",
    status: "pending",
    amount: "5000.00",
    currency: "NGN",
    source_currency: "NGN",
    fee: "100.00",
    total_debited: "5100.00",
    destination: "pd_7Kq2mNv4XbR9dLc0",
    reference: "payout-001",
    failure_reason: null,
    created_at: "2026-08-07T14:30:00.000Z",
    ...overrides,
  });
}

describe("Bachs payout surface (bank codes, account resolve, payouts)", () => {
  let http: MockHttpClient;
  let adapter: BachsAdapter;

  beforeEach(() => {
    http = new MockHttpClient();
    adapter = createAdapter(http);
  });

  it("lists bank codes by currency-derived country", async () => {
    http.on("GET", `${BASE_URL}/v1/reference/banks`, {
      status: 200,
      body: JSON.stringify({ country: "NG", banks: [{ name: "Providus Bank", code: "101" }] }),
    });

    const result = await adapter.listBankCodes({ currency: "NGN" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual([{ code: "101", name: "Providus Bank", currency: "NGN" }]);
    expect(http.getRequests()[0]!.url).toContain("country=NG");
  });

  it("resolves a bank account", async () => {
    http.on("POST", `${BASE_URL}/v1/misc/bank-accounts/resolve`, {
      status: 200,
      body: JSON.stringify({ resolved: true, account_name: "ADA OKAFOR", account_number: "0123456789", message: null }),
    });

    const result = await adapter.resolveAccount({
      accountNumber: "0123456789",
      bankCode: "101",
      currency: "NGN",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.accountName).toBe("ADA OKAFOR");
    expect(result.value.accountNumber).toBe("0123456789");
    const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as { country?: string };
    expect(body.country).toBe("NG");
  });

  it("surfaces an unresolved account as a non-retryable provider error", async () => {
    http.on("POST", `${BASE_URL}/v1/misc/bank-accounts/resolve`, {
      status: 200,
      body: JSON.stringify({ resolved: false, account_name: null, account_number: null, message: "Account not found" }),
    });

    const result = await adapter.resolveAccount({
      accountNumber: "0000000000",
      bankCode: "101",
      currency: "NGN",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe("Account not found");
    expect(result.error.httpStatus).toBe(422);
    expect(result.error.isRetryable).toBe(false);
  });

  it("creates a payout destination as a transfer recipient", async () => {
    http.on("POST", `${BASE_URL}/v1/payouts/destinations`, {
      status: 201,
      body: JSON.stringify({
        id: "pd_7Kq2mNv4XbR9dLc0",
        name: "Treasury",
        type: "bank_account",
        currency: "NGN",
        status: "pending_review",
        account_number: "0123456789",
        account_name: "ADA OKAFOR",
        bank_code: "101",
        created_at: "2026-08-07T14:30:00.000Z",
      }),
    });

    const result = await adapter.createRecipient({
      name: "Treasury",
      accountNumber: "0123456789",
      bankCode: "101",
      currency: "NGN",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.code).toBe("pd_7Kq2mNv4XbR9dLc0");
    expect(result.value.accountNumber).toBe("0123456789");
    const body = JSON.parse(http.getRequests()[0]!.body ?? "{}") as { currency?: string; account_number?: string };
    expect(body.currency).toBe("NGN");
    expect(body.account_number).toBe("0123456789");
  });

  it("initiates a payout with a decimal-string amount and an idempotency key", async () => {
    http.on("POST", `${BASE_URL}/v1/payouts`, { status: 200, body: payoutJson() });

    const result = await adapter.initiateTransfer({
      amount: Money({ amount: 500000, currency: "NGN" }),
      currency: "NGN",
      recipientCode: "pd_7Kq2mNv4XbR9dLc0",
      reference: "payout-001",
      reason: "Monthly payout",
      idempotencyKey: "payout-001",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).toBe("pay_4Xr9dLc0mNv7Kq2B");
    expect(result.value.transferCode).toBe("pay_4Xr9dLc0mNv7Kq2B");
    expect(result.value.amount).toEqual({ amount: 500000, currency: "NGN" });
    expect(result.value.status).toEqual({ kind: "pending" });
    expect(result.value.recipient.code).toBe("pd_7Kq2mNv4XbR9dLc0");

    const request = http.getRequests()[0]!;
    const body = JSON.parse(request.body ?? "{}") as { amount?: string; destination?: string };
    expect(body.amount).toBe("5000.00");
    expect(body.destination).toBe("pd_7Kq2mNv4XbR9dLc0");
    expect(request.idempotencyKey).toBe("payout-001");
  });

  it("rejects a transfer whose currency disagrees with the amount", async () => {
    await expect(
      adapter.initiateTransfer({
        amount: Money({ amount: 500000, currency: "NGN" }),
        currency: "USD",
        recipientCode: "pd_7Kq2mNv4XbR9dLc0",
        reference: "payout-001",
      }),
    ).rejects.toThrow(ValidationError);

    expect(http.getRequests()).toHaveLength(0);
  });

  it("fetches a settled payout", async () => {
    http.on("GET", `${BASE_URL}/v1/payouts/pay_4Xr9dLc0mNv7Kq2B`, {
      status: 200,
      body: payoutJson({ status: "completed", completed_at: "2026-08-07T15:00:00.000Z" }),
    });

    const result = await adapter.fetchTransfer("pay_4Xr9dLc0mNv7Kq2B");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.status).toEqual({ kind: "succeeded", settledAt: new Date("2026-08-07T15:00:00.000Z") });
    expect(result.value.completedAt).toEqual(new Date("2026-08-07T15:00:00.000Z"));
  });

  it("maps a failed payout with its reason", async () => {
    http.on("GET", `${BASE_URL}/v1/payouts/pay_failed`, {
      status: 200,
      body: payoutJson({ id: "pay_failed", status: "failed", failure_reason: "Bank rejected the transfer" }),
    });

    const result = await adapter.fetchTransfer("pay_failed");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.status.kind).toBe("failed");
    expect(result.value.failureReason).toBe("Bank rejected the transfer");
  });

  it("lists payouts with the requested page", async () => {
    http.on("GET", `${BASE_URL}/v1/payouts`, {
      status: 200,
      body: JSON.stringify({ total: 3, items: [JSON.parse(payoutJson()) as object] }),
    });

    const result = await adapter.listTransfers({ page: 2, perPage: 25 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.total).toBe(3);
    expect(result.value.page).toBe(2);
    expect(result.value.perPage).toBe(25);
    const url = http.getRequests()[0]!.url;
    expect(url).toContain("limit=25");
    expect(url).toContain("offset=25");
  });

  it("propagates provider failures", async () => {
    http.on("GET", `${BASE_URL}/v1/payouts`, { status: 500, body: "{}" });
    const result = await adapter.listTransfers();
    expect(result.ok).toBe(false);
  });
});
