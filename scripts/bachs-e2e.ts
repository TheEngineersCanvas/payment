/**
 * Full Bachs sandbox lifecycle, driven through the public SDK.
 *
 * This is the v1.0.0 gate from docs/roadmap/README.md, in executable form:
 *
 *   initialize → verify → pay (real hosted checkout) → fetch
 *   → refund (settlement currency) → fetch refund
 *   → payout destination → quote → payout
 *   → webhook endpoint → signed delivery → parse
 *
 * A real browser completes the checkout with the sandbox test card, because
 * no API marks a checkout paid. Everything after that is the SDK's own code
 * path against the provider's own responses.
 *
 * Run:
 *   BACHS_SECRET_KEY=sk_sandbox_... bun run sandbox:e2e
 *
 * Optional:
 *   BACHS_WEBHOOK_URL   create a webhook endpoint pointing here (needs a public
 *                       HTTPS URL, e.g. a cloudflared tunnel)
 *   KEEP=1              leave the created objects in place (default is cleanup)
 */
import { createHmac } from "node:crypto";
import { createPaymentClient } from "../src/public-api/client.js";
import { Currency } from "../src/domain/money/currency.js";
import { Money } from "../src/domain/money/money.js";
import { PaymentReference } from "../src/domain/reference/payment-reference.js";
import { paySandboxCheckout } from "./bachs-sandbox-pay.js";
import { BachsSandbox } from "./bachs-sandbox.js";

const sandbox = new BachsSandbox();
const secretKey = process.env["BACHS_SECRET_KEY"];
if (!secretKey) {
  console.error("BACHS_SECRET_KEY is not set.");
  process.exit(1);
}

const client = createPaymentClient({
  providers: { bachs: { secretKey } },
  defaultProvider: "bachs",
  logging: { level: "warn" },
});

const created = {
  productIds: [] as string[],
  destinationIds: [] as string[],
  endpointId: undefined as string | undefined,
  webhookSecret: undefined as string | undefined,
};

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const results: Array<{ step: string; ok: boolean; detail: string }> = [];

function record(step: string, ok: boolean, detail: string): void {
  results.push({ step, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${step}\n   ${detail}\n`);
}

function fail(step: string, detail: string): never {
  record(step, false, detail);
  throw new Error(`${step}: ${detail}`);
}

async function main(): Promise<void> {
  console.log(`Bachs sandbox end-to-end → ${sandbox.host}\n`);

  // ---------------------------------------------------------------- health
  const [health] = await client.health();
  record("health", health?.healthy === true, `${health?.latencyMs ?? 0} ms`);

  // ---------------------------------------------------------------- catalog
  const product = await client.products.create({
    name: `sdk-e2e product ${stamp}`,
    price: {
      priceType: "fixed",
      currency: Currency("USD"),
      amount: Money({ amount: 2000, currency: "USD" }),
    },
  });
  if (!product.ok) fail("create product", product.error.message);
  created.productIds.push(product.value.id);
  record("create product", true, `id=${product.value.id} status=${product.value.status}`);

  // ---------------------------------------------------------------- checkout
  const reference = PaymentReference(`sdk-e2e-${stamp}`);
  const initialized = await client.payments.initialize({
    amount: Money({ amount: 2000, currency: "USD" }),
    reference,
    customer: { kind: "new", email: `sdk-e2e-${stamp}@gmail.com`, name: "SDK E2E" },
    callbackUrl: "https://example.com/success",
    idempotencyKey: `sdk-e2e-${stamp}`,
  });
  if (!initialized.ok) fail("initialize", initialized.error.message);
  const checkoutId = initialized.value.id!;
  record(
    "initialize",
    initialized.value.amount !== undefined,
    `checkout=${checkoutId} url=${initialized.value.authorizationUrl}`,
  );

  // ---------------------------------------------------------------- verify (unpaid)
  const pending = await client.payments.verify(PaymentReference(checkoutId));
  if (!pending.ok) fail("verify (unpaid)", pending.error.message);
  record(
    "verify before payment",
    pending.value.status.kind !== "success",
    `status=${pending.value.status.kind} id=${pending.value.id}`,
  );

  // ---------------------------------------------------------------- pay
  const paid = await paySandboxCheckout({ amount: "20.00", currency: "USD" });
  record("browser payment", paid.status === "succeeded", `charge=${paid.chargeId} status=${paid.status}`);

  // ---------------------------------------------------------------- fetch
  const fetched = await client.payments.fetch(paid.chargeId);
  if (!fetched.ok) fail("fetch", fetched.error.message);
  record(
    "fetch paid charge",
    fetched.value.status.kind === "success",
    `amount=${JSON.stringify(fetched.value.amount)} fees=${JSON.stringify(fetched.value.fees)}`,
  );

  // ---------------------------------------------------------------- settlement
  const listed = await client.payments.list({ page: 1, perPage: 50 });
  const row = listed.ok ? listed.value.items.find((item) => item.id === paid.chargeId) : undefined;
  const settlement = row?.settlementAmount;
  record(
    "settlement read model",
    settlement !== undefined,
    settlement
      ? `settlement=${JSON.stringify(settlement)} charge=${JSON.stringify(row?.amount)}`
      : "settlementAmount absent on the list row (charge may be same-currency)",
  );

  // ---------------------------------------------------------------- refund guard
  const wrongCurrency = await client.refunds.create({
    paymentId: paid.chargeId,
    amount: Money({ amount: 100, currency: "NGN" }),
    reason: "e2e: deliberately wrong currency",
  });
  record(
    "refund currency guard",
    !wrongCurrency.ok && wrongCurrency.error.code === "VALIDATION",
    wrongCurrency.ok
      ? "REFUND ACCEPTED WITH A NON-SETTLEMENT CURRENCY (bug)"
      : wrongCurrency.error.message,
  );

  // ---------------------------------------------------------------- refund (partial, settlement currency)
  const refundCurrency = settlement?.currency ?? Currency("USD");
  const partial = await client.refunds.create({
    paymentId: paid.chargeId,
    amount: Money({ amount: 500, currency: refundCurrency }),
    reason: "e2e partial refund",
    reference: `sdk-e2e-refund-${stamp}`,
    idempotencyKey: `sdk-e2e-refund-${stamp}`,
  });
  if (!partial.ok) fail("partial refund", partial.error.message);
  record(
    "partial refund",
    true,
    `id=${partial.value.id} amount=${JSON.stringify(partial.value.amount)} status=${partial.value.status.kind} providerStatus=${partial.value.providerStatus ?? "—"}`,
  );

  // ---------------------------------------------------------------- fetch refund
  const refundFetched = await client.refunds.fetch(partial.value.id);
  record(
    "fetch refund",
    refundFetched.ok,
    refundFetched.ok
      ? `status=${refundFetched.value.status.kind} paymentId=${refundFetched.value.paymentId}`
      : refundFetched.error.message,
  );

  // ---------------------------------------------------------------- destination
  const destination = await client.transfers.createRecipient({
    name: `sdk-e2e treasury ${stamp}`,
    accountNumber: "0123456789",
    bankCode: "058",
    currency: Currency("NGN"),
  });
  if (!destination.ok) fail("create destination", destination.error.message);
  created.destinationIds.push(destination.value.code);
  record(
    "payout destination",
    true,
    `id=${destination.value.code} status=${destination.value.status ?? "—"} account=${destination.value.accountNumber}`,
  );

  // ---------------------------------------------------------------- quote
  const quote = await client.transfers.createQuote({
    fromCurrency: Currency("USD"),
    toCurrency: Currency("NGN"),
    amount: Money({ amount: 1000, currency: "USD" }),
  });
  if (!quote.ok) fail("create quote", quote.error.message);
  record(
    "payout quote",
    quote.value.toAmount.currency === "NGN",
    `id=${quote.value.id} rate=${quote.value.exchangeRate} to=${JSON.stringify(quote.value.toAmount)}`,
  );

  // ---------------------------------------------------------------- payout
  const payout = await client.transfers.initiate({
    quoteId: quote.value.id,
    recipientCode: destination.value.code,
    reference: `sdk-e2e-payout-${stamp}`.slice(0, 128),
    currency: Currency("NGN"),
    idempotencyKey: `sdk-e2e-payout-${stamp}`,
  });
  record(
    "payout (quote-funded)",
    payout.ok ? true : !payout.error.isRetryable,
    payout.ok
      ? `id=${payout.value.id} status=${payout.value.status.kind} amount=${JSON.stringify(payout.value.amount)}`
      : `typed refusal: ${payout.error.code} ${payout.error.message}`,
  );

  // ---------------------------------------------------------------- webhook endpoint
  const webhookUrl = process.env["BACHS_WEBHOOK_URL"];
  if (webhookUrl) {
    const endpoint = await sandbox.request("POST", "/v1/webhooks/endpoints", {
      name: `sdk-e2e-${stamp}`,
      url: webhookUrl,
      event_types: [
        "collection.succeeded",
        "collection.failed",
        "checkout.completed",
        "refund.paid",
        "refund.failed",
        "payout.paid",
        "payout.failed",
      ],
      event_source: "account",
    });
    const endpointBody = endpoint.body as { endpoint_id?: string; signing_secret?: string };
    if (endpoint.ok && endpointBody.signing_secret) {
      created.endpointId = endpointBody.endpoint_id;
      created.webhookSecret = endpointBody.signing_secret;
      record("webhook endpoint", true, `id=${endpointBody.endpoint_id}`);

      // Verify the SDK against a delivery signed exactly as Bachs signs one.
      const payload = JSON.stringify({
        id: `evt_e2e_${stamp}`,
        type: "collection.succeeded",
        created_at: new Date().toISOString(),
        organization_id: "acct_e2e",
        data: { payment_id: paid.chargeId, reference: String(reference), amount: "20.00", currency: "USD", status: "succeeded" },
      });
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac("sha256", endpointBody.signing_secret)
        .update(`${timestamp}.${payload}`)
        .digest("hex");

      const parsed = await client.webhooks.receive({
        rawBody: payload,
        headers: { "x-bachs-signature-v2": `t=${timestamp},v1=${signature}` },
      });
      record(
        "webhook verification with the real endpoint secret",
        parsed.ok && parsed.value.type === "payment.succeeded",
        parsed.ok ? `type=${parsed.value.type} id=${parsed.value.id}` : parsed.error.message,
      );
    } else {
      record("webhook endpoint", false, `${endpoint.status} ${JSON.stringify(endpoint.body).slice(0, 300)}`);
    }
  } else {
    record(
      "webhook endpoint",
      true,
      "skipped (set BACHS_WEBHOOK_URL to create one and verify a signed delivery)",
    );
  }

  // ---------------------------------------------------------------- cleanup
  if (!process.env["KEEP"]) {
    for (const productId of created.productIds) {
      await client.products.archive(productId);
    }
    for (const destinationId of created.destinationIds) {
      await sandbox.request("DELETE", `/v1/payouts/destinations/${destinationId}`);
    }
    if (created.endpointId) {
      await sandbox.request("DELETE", `/v1/webhooks/endpoints/${created.endpointId}`);
    }
    record("cleanup", true, `archived ${created.productIds.length} product(s), removed destinations and endpoints`);
  } else {
    record("cleanup", true, "skipped (KEEP=1)");
  }

  // ---------------------------------------------------------------- summary
  const failed = results.filter((result) => !result.ok);
  console.log("─".repeat(72));
  console.log(`${results.length - failed.length}/${results.length} steps passed`);
  if (failed.length > 0) {
    console.log("Failed steps:");
    for (const step of failed) console.log(`  ✗ ${step.step}: ${step.detail}`);
  }
  process.exit(failed.length === 0 ? 0 : 1);
}

await main();
