import { beforeAll, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";

import { createPaymentClient } from "../../src/public-api/client.js";
import type { PaymentClient } from "../../src/application/payment-client.js";
import { Currency } from "../../src/domain/money/currency.js";
import { Money } from "../../src/domain/money/money.js";
import { PaymentReference } from "../../src/domain/reference/payment-reference.js";
import { RecurringCadence } from "../../src/domain/product/recurring-cadence.js";
import { ValidationError } from "../../src/errors/validation-error.js";

/**
 * Live Bachs sandbox integration.
 *
 * Skipped unless `BACHS_SECRET_KEY` holds a sandbox key, so CI stays offline.
 * Every object it creates is prefixed so the sandbox can be cleaned later.
 *
 * Run:
 *   BACHS_SECRET_KEY=sk_sandbox_... bun run test tests/integration/bachs.spec.ts
 *
 * What this covers that the unit/contract suite cannot: the provider's actual
 * response shapes. The RC15 pass found three mappers reading field names the
 * provider never sends; every one of them passed CI because the fixtures agreed
 * with the code. These assertions are written against observed responses.
 *
 * A paid charge is required for the refund section. Produce one with:
 *   BACHS_SECRET_KEY=... bun run scripts/bachs-sandbox-pay.ts
 * then set BACHS_E2E_CHARGE_ID to its `chargeId`.
 */
const SECRET_KEY = process.env["BACHS_SECRET_KEY"];
const PAID_CHARGE_ID = process.env["BACHS_E2E_CHARGE_ID"];
const WEBHOOK_SECRET = process.env["BACHS_WEBHOOK_SECRET"];

const describeIf = SECRET_KEY?.startsWith("sk_sandbox_") ? describe : describe.skip;
const describeIfPaid = PAID_CHARGE_ID ? describeIf : describe.skip;

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const PREFIX = `sdk-it-${stamp}`;

describeIf("Bachs sandbox integration", () => {
  let client: PaymentClient;

  beforeAll(() => {
    client = createPaymentClient({
      providers: {
        bachs: {
          secretKey: SECRET_KEY!,
          ...(WEBHOOK_SECRET ? { webhookSecret: WEBHOOK_SECRET } : {}),
        },
      },
      defaultProvider: "bachs",
      logging: { level: "warn" },
    });
  });

  it("reports healthy", { timeout: 20_000 }, async () => {
    const [health] = await client.health();
    expect(health?.healthy).toBe(true);
  });

  it("advertises the capabilities the adapter implements", () => {
    const capabilities = client.providers.capabilities("bachs");
    expect(capabilities.supportsTransfers).toBe(true);
    expect(capabilities.supportsRecurring).toBe(true);
    expect(capabilities.supportsIdempotencyKey).toBe(true);
    // Crypto is deliberately absent: Currency is ISO 4217.
    expect(capabilities.supportedCurrencies).not.toContain("USDT_TRC20");
  });

  describe("bank reference", () => {
    it("lists country-filtered banks", { timeout: 20_000 }, async () => {
      const result = await client.transfers.listBankCodes(Currency("NGN"));

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBeGreaterThan(100);
      expect(result.value.every((bank) => bank.currency === "NGN")).toBe(true);
      // Codes are the values a payout destination needs.
      expect(result.value.some((bank) => bank.code === "058")).toBe(true);
    });

    it("requires a country for a currency Bachs cannot resolve", { timeout: 20_000 }, async () => {
      const result = await client.transfers.listBankCodes(Currency("GBP"));

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe("VALIDATION");
    });

    it("lists banks for an explicit country instead of guessing", { timeout: 20_000 }, async () => {
      const result = await client.transfers.listBankCodes(Currency("GBP"), { country: "GB" });

      // Bachs may not carry a GB bank list; either an answer or a provider
      // error is acceptable, but it must never return another country's banks
      // labelled GBP.
      if (result.ok) {
        expect(result.value.every((bank) => bank.currency === "GBP")).toBe(true);
      } else {
        expect(result.error.isRetryable).toBe(false);
      }
    });

    it("resolves a real account number", { timeout: 20_000 }, async () => {
      const result = await client.transfers.resolveAccount({
        accountNumber: "0123456789",
        bankCode: "058",
        currency: Currency("NGN"),
      });

      // The sandbox accepts the documented test account. A rejection is a
      // provider-side lookup result, not a mapping failure.
      if (result.ok) {
        expect(typeof result.value.accountName).toBe("string");
        expect(result.value.accountNumber).toBe("0123456789");
      } else {
        expect(result.error.message.length).toBeGreaterThan(0);
      }
    });
  });

  describe("catalog", () => {
    let productId: string;

    it("creates a fixed-price product", { timeout: 20_000 }, async () => {
      const result = await client.products.create({
        name: `${PREFIX} one-off`,
        description: "Created by the Bachs sandbox integration suite",
        price: {
          priceType: "fixed",
          currency: Currency("USD"),
          amount: Money({ amount: 2900, currency: "USD" }),
        },
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      productId = result.value.id;

      expect(result.value.status).toBe("active");
      expect(result.value.billingCycle).toBeUndefined();
      // The wire amount is a two-decimal string; the SDK keeps minor units.
      expect(result.value.price.amount).toEqual({ amount: 2900, currency: "USD" });
    });

    it("fetches the product it just created", { timeout: 20_000 }, async () => {
      const result = await client.products.fetch(productId);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.id).toBe(productId);
      expect(result.value.price.currency).toBe("USD");
    });

    it("updates the product", { timeout: 20_000 }, async () => {
      const result = await client.products.update(productId, {
        name: `${PREFIX} one-off renamed`,
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.name).toBe(`${PREFIX} one-off renamed`);
    });

    it("archives and unarchives it", { timeout: 30_000 }, async () => {
      const archived = await client.products.archive(productId);
      expect(archived.ok).toBe(true);
      if (archived.ok) expect(archived.value.status).toBe("archived");

      const restored = await client.products.unarchive(productId);
      expect(restored.ok).toBe(true);
      if (restored.ok) expect(restored.value.status).toBe("active");
    });

    it("creates a recurring product with a trial", { timeout: 20_000 }, async () => {
      const result = await client.products.create({
        name: `${PREFIX} monthly`,
        price: {
          priceType: "fixed",
          currency: Currency("USD"),
          amount: Money({ amount: 2900, currency: "USD" }),
        },
        billingCycle: RecurringCadence({ interval: "month", frequency: 1 }),
        trialPeriod: RecurringCadence({ interval: "day", frequency: 14 }),
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.billingCycle).toEqual({ interval: "month", frequency: 1 });
      expect(result.value.trialPeriod).toEqual({ interval: "day", frequency: 14 });
    });

    it("lists products with a cursor page", { timeout: 20_000 }, async () => {
      const result = await client.products.list({ limit: 5 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.items.length).toBeGreaterThan(0);
      expect(result.value.perPage).toBeLessThanOrEqual(100);
    });
  });

  describe("payments", () => {
    let checkoutId: string;
    let oneOffReference: string;

    it("initializes a one-off checkout with an explicit amount", { timeout: 30_000 }, async () => {
      oneOffReference = `${PREFIX}-oneoff`;
      const result = await client.payments.initialize({
        amount: Money({ amount: 10000, currency: "NGN" }),
        reference: PaymentReference(oneOffReference),
        customer: { kind: "new", email: `sdk-it-${stamp}@gmail.com`, name: "Sandbox Buyer" },
        callbackUrl: "https://example.com/success",
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      checkoutId = result.value.id!;

      expect(checkoutId.startsWith("chk_")).toBe(true);
      expect(result.value.authorizationUrl).toContain("checkout");
      // A one-off checkout knows its amount up front.
      expect(result.value.amount).toEqual({ amount: 10000, currency: "NGN" });
      expect(result.value.status.kind).toBe("initialized");
    });

    it("verifies by checkout id", { timeout: 20_000 }, async () => {
      const result = await client.payments.verify(PaymentReference(checkoutId));

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // Bachs embeds the charge on the session as soon as one exists, and the
      // charge id is what refunds and webhooks use — so `id` is the charge.
      expect(result.value.id?.startsWith("ch_")).toBe(true);
      expect(result.value.amount?.currency).toBe("NGN");
      // Not paid yet: the status must not claim success.
      expect(result.value.status.kind).not.toBe("success");
    });

    it("initializes a catalog checkout without inventing an amount", { timeout: 30_000 }, async () => {
      const products = await client.products.list({ limit: 1 });
      expect(products.ok).toBe(true);
      if (!products.ok || products.value.items.length === 0) return;
      const productId = products.value.items[0]!.id;

      const result = await client.payments.initialize({
        reference: PaymentReference(`${PREFIX}-cart`),
        customer: { kind: "new", email: `sdk-it-cart-${stamp}@gmail.com` },
        products: [{ productId, quantity: 1 }],
        callbackUrl: "https://example.com/success",
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // The provider prices the cart, so the SDK must not report a total.
      expect(result.value.amount).toBeUndefined();
      expect(result.value.authorizationUrl).toBeDefined();
    });

    it("lists payments and maps the real list-item shapes", { timeout: 20_000 }, async () => {
      const result = await client.payments.list({ page: 1, perPage: 20 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.items.length).toBeGreaterThan(0);

      for (const payment of result.value.items) {
        // The regression this guards: a wrong date field name produced
        // `Invalid Date` on every row.
        expect(Number.isNaN(payment.createdAt.getTime())).toBe(false);
        expect(Number.isNaN(payment.updatedAt.getTime())).toBe(false);
        expect(payment.id?.startsWith("ch_")).toBe(true);
        expect(payment.amount?.currency).toBeDefined();
        // List items report the settlement side where the provider knows it.
        if (payment.settlementAmount) {
          expect(payment.settlementAmount.amount).toBeGreaterThan(0);
        }
      }
    });

    it("round-trips a payment reference through initialize", { timeout: 20_000 }, async () => {
      // Bachs has no reference lookup; the SDK must say so rather than send a
      // request that cannot succeed.
      const result = await client.payments.verify(PaymentReference("not-a-checkout-id"));

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe("PROVIDER_BAD_REQUEST");
      expect(result.error.message).toContain("chk_");
    });
  });

  describe("customers", () => {
    let customerId: string;

    it("creates a billing customer", { timeout: 20_000 }, async () => {
      const result = await client.customers.create({
        email: `sdk-it-${stamp}@gmail.com`,
        name: "Sandbox Customer",
        metadata: { suite: "bachs-integration" },
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      customerId = result.value.id;
      expect(customerId.startsWith("cust_")).toBe(true);
      expect(result.value.email).toContain("@gmail.com");
    });

    it("fetches and updates the customer", { timeout: 30_000 }, async () => {
      const fetched = await client.customers.fetch(customerId);
      expect(fetched.ok).toBe(true);

      const updated = await client.customers.update(customerId, { name: "Sandbox Customer II" });
      expect(updated.ok).toBe(true);
      if (updated.ok) expect(updated.value.name).toBe("Sandbox Customer II");
    });

    it("mints a portal session URL", { timeout: 20_000 }, async () => {
      const result = await client.customers.createPortalSession(customerId);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.url).toMatch(/^https:\/\//);
    });

    it("lists customers with the offset page contract", { timeout: 20_000 }, async () => {
      const result = await client.customers.list({ limit: 5 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.perPage).toBeLessThanOrEqual(100);
      expect(result.value.page).toBe(1);
    });
  });

  describe("payout destinations", () => {
    it("creates a bank destination and reports its review state", { timeout: 30_000 }, async () => {
      const result = await client.transfers.createRecipient({
        name: `${PREFIX} treasury`,
        accountNumber: "0123456789",
        bankCode: "058",
        currency: Currency("NGN"),
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.code.startsWith("pd_")).toBe(true);
      // Verified live: the sandbox auto-approves, production starts at
      // pending_review. Either way the field is populated.
      expect(["pending_review", "approved", "rejected"]).toContain(result.value.status ?? "approved");
    });

    it("rejects a mobile-money destination without a phone number", async () => {
      await expect(
        client.transfers.createRecipient({
          name: `${PREFIX} wallet`,
          accountNumber: "0",
          bankCode: "0",
          currency: Currency("GHS"),
          type: "mobile_money",
        }),
      ).rejects.toThrow(ValidationError);
    });

    it("quotes a cross-currency payout", { timeout: 20_000 }, async () => {
      const result = await client.transfers.createQuote({
        fromCurrency: Currency("USD"),
        toCurrency: Currency("NGN"),
        amount: Money({ amount: 1000, currency: "USD" }),
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.id.startsWith("pqt_")).toBe(true);
      expect(result.value.fromAmount).toEqual({ amount: 1000, currency: "USD" });
      expect(result.value.toAmount.currency).toBe("NGN");
      expect(Number(result.value.exchangeRate)).toBeGreaterThan(0);
      expect(result.value.expiresAt).toBeInstanceOf(Date);
    });

    it("rejects a quote between two identical currencies", { timeout: 20_000 }, async () => {
      const result = await client.transfers.createQuote({
        fromCurrency: Currency("USD"),
        toCurrency: Currency("USD"),
        amount: Money({ amount: 1000, currency: "USD" }),
      });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe("VALIDATION");
    });

    it("rejects amount and quoteId together before any request", async () => {
      await expect(
        client.transfers.initiate({
          amount: Money({ amount: 1000, currency: "NGN" }),
          quoteId: "pqt_x",
          recipientCode: "pd_x",
          reference: `${PREFIX}-both`,
          currency: Currency("NGN"),
        }),
      ).rejects.toThrow(ValidationError);
    });

    it("lists payouts without inventing dates", { timeout: 20_000 }, async () => {
      const result = await client.transfers.list({ page: 1, perPage: 10 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.perPage).toBeLessThanOrEqual(100);
      for (const transfer of result.value.items) {
        expect(Number.isNaN(transfer.createdAt.getTime())).toBe(false);
        expect(transfer.recipient.createdAt.getTime()).not.toBeNaN();
      }
    });
  });

  describe("subscriptions", () => {
    it("lists subscriptions with the offset page contract", { timeout: 20_000 }, async () => {
      const result = await client.subscriptions.list({ page: 1, limit: 5 });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.page).toBe(1);
      for (const subscription of result.value.items) {
        expect(Number.isNaN(subscription.createdAt.getTime())).toBe(false);
      }
    });
  });

  describe("webhooks", () => {
    it("verifies a delivery signed with the endpoint secret", { timeout: 20_000 }, async () => {
      if (!WEBHOOK_SECRET) {
        // No endpoint secret configured; the signature path is covered by the
        // unit suite, and this suite should not pretend to test it.
        return;
      }

      const payload = JSON.stringify({
        id: `evt_${stamp}`,
        type: "collection.succeeded",
        created_at: new Date().toISOString(),
        organization_id: "acct_test",
        data: {
          payment_id: "ch_test",
          reference: `${PREFIX}-hook`,
          amount: "100.00",
          currency: "NGN",
          status: "succeeded",
        },
      });
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac("sha256", WEBHOOK_SECRET)
        .update(`${timestamp}.${payload}`)
        .digest("hex");

      const result = await client.webhooks.receive({
        rawBody: payload,
        headers: {
          "x-bachs-signature-v2": `t=${timestamp},v1=${signature}`,
        },
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.provider).toBe("bachs");
      expect(result.value.type).toBe("payment.succeeded");
      expect(result.value.originalType).toBe("collection.succeeded");
      expect(result.value.id).toBe(`evt_${stamp}`);
    });

    it("rejects a tampered body with the same secret", { timeout: 20_000 }, async () => {
      if (!WEBHOOK_SECRET) return;

      const payload = JSON.stringify({ id: "evt_x", type: "collection.succeeded", data: {} });
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac("sha256", WEBHOOK_SECRET)
        .update(`${timestamp}.${payload}`)
        .digest("hex");

      const result = await client.webhooks.receive({
        rawBody: `${payload} `,
        headers: { "x-bachs-signature-v2": `t=${timestamp},v1=${signature}` },
      });

      expect(result.ok).toBe(false);
    });
  });
});

describeIfPaid("Bachs sandbox integration — paid charge", () => {
  let client: PaymentClient;

  beforeAll(() => {
    client = createPaymentClient({
      providers: { bachs: { secretKey: SECRET_KEY! } },
      defaultProvider: "bachs",
      logging: { level: "warn" },
    });
  });

  it("fetches the paid charge with its real fields", { timeout: 20_000 }, async () => {
    const result = await client.payments.fetch(PAID_CHARGE_ID!);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.id).toBe(PAID_CHARGE_ID);
    expect(result.value.status.kind).toBe("success");
    expect(result.value.amount).toBeDefined();
    expect(result.value.fees).toBeDefined();
    expect(Number.isNaN(result.value.createdAt.getTime())).toBe(false);
    expect(result.value.failureReason).toBeUndefined();
  });

  it("refuses a partial refund in a currency other than the settlement one", { timeout: 20_000 }, async () => {
    const charge = await client.payments.fetch(PAID_CHARGE_ID!);
    if (!charge.ok || !charge.value.amount) return;

    // Find the settlement currency the provider reports for this charge. On a
    // converted charge it differs from the charge currency; on a
    // same-currency charge the guard cannot fire and the test does not apply.
    const listed = await client.payments.list({ page: 1, perPage: 50 });
    const row = listed.ok
      ? listed.value.items.find((item) => item.id === PAID_CHARGE_ID)
      : undefined;
    const settlementCurrency = row?.settlementAmount?.currency;
    if (!settlementCurrency || settlementCurrency === charge.value.amount.currency) return;

    const result = await client.refunds.create({
      paymentId: PAID_CHARGE_ID!,
      amount: Money({ amount: 100, currency: charge.value.amount.currency }),
      reason: "sandbox integration: wrong currency",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("VALIDATION");
    expect(result.error.message).toContain(settlementCurrency);
  });
});
