/**
 * Live Bachs sandbox probe.
 *
 * Answers the questions the SDK's contract depends on but which no published
 * document settles. Each probe prints the raw provider answer and, where the
 * SDK makes an assumption, the assumption being tested.
 *
 * Run:
 *   BACHS_SECRET_KEY=sk_sandbox_... bun run scripts/probe-bachs-sandbox.ts
 *
 * Everything it creates is prefixed `sdk-probe-` so the sandbox can be cleaned
 * up later.
 */
import { BachsSandbox } from "./bachs-sandbox.js";

const sandbox = new BachsSandbox();
const PREFIX = "sdk-probe";
const stamp = new Date().toISOString().replace(/[:.]/g, "-");

interface ProbeResult {
  readonly name: string;
  readonly question: string;
  readonly verdict: "confirmed" | "contradicted" | "inconclusive";
  readonly detail: string;
}

const results: ProbeResult[] = [];

function record(
  name: string,
  question: string,
  verdict: ProbeResult["verdict"],
  detail: string,
): void {
  results.push({ name, question, verdict, detail });
  const mark = verdict === "confirmed" ? "✓" : verdict === "contradicted" ? "✗" : "?";
  console.log(`${mark} ${name}`);
  console.log(`   Q: ${question}`);
  console.log(`   ${detail}\n`);
}

async function main(): Promise<void> {
  console.log(`Bachs sandbox probe → ${sandbox.host} (${stamp})\n`);

  // ---------------------------------------------------------------------
  // 1. Which currencies does the account actually accept?
  // ---------------------------------------------------------------------
  const currencies = await sandbox.list("/v1/currencies/supported") as {
    fiat?: ReadonlyArray<string>;
    crypto?: ReadonlyArray<string>;
  };
  const fiat = currencies.fiat ?? [];
  record(
    "supported currencies",
    "Does the SDK's collection-currency list match the account's?",
    fiat.includes("NGN") && fiat.includes("USD") ? "confirmed" : "contradicted",
    `fiat: ${fiat.join(", ")}`,
  );

  // ---------------------------------------------------------------------
  // 2. UGX/RWF precision (technical debt #21)
  // ---------------------------------------------------------------------
  const ugxAmount = await probeCurrencyPrecision("UGX");
  record(
    "UGX precision (debt #21)",
    "Does Bachs treat UGX as zero-decimal (ISO 4217) or two-decimal (as the SDK assumes)?",
    ugxAmount.verdict,
    ugxAmount.detail,
  );

  // ---------------------------------------------------------------------
  // 3. Bank list country behaviour (F16)
  // ---------------------------------------------------------------------
  const banks = await sandbox.request("GET", "/v1/reference/banks?country=NG");
  const bankBody = banks.body as { country?: string; banks?: ReadonlyArray<{ code: string }> };
  record(
    "bank list by country",
    "Does /v1/reference/banks honour the country filter the SDK sends?",
    bankBody.country === "NG" && (bankBody.banks?.length ?? 0) > 0 ? "confirmed" : "contradicted",
    `country=${String(bankBody.country)} banks=${bankBody.banks?.length ?? 0}`,
  );

  const banksNoCountry = await sandbox.request("GET", "/v1/reference/banks");
  const noCountryBody = banksNoCountry.body as { country?: string; banks?: ReadonlyArray<unknown> };
  record(
    "bank list without country",
    "Does omitting country fall back to the platform's country (which would mislabel banks)?",
    noCountryBody.country !== undefined ? "confirmed" : "inconclusive",
    `status=${banksNoCountry.status} country=${String(noCountryBody.country)} banks=${noCountryBody.banks?.length ?? 0}`,
  );

  // ---------------------------------------------------------------------
  // 4. Settlement currency (F5)
  // ---------------------------------------------------------------------
  const checkout = await createCheckout();
  if (checkout) {
    const session = await sandbox.request("GET", `/v1/checkout-sessions/${checkout.checkoutId}`);
    const sessionBody = session.body as Record<string, unknown>;
    record(
      "checkout session shape",
      "Does the create/get response carry the fields the mapper reads?",
      typeof sessionBody["checkout_id"] === "string" && typeof sessionBody["amount"] === "string"
        ? "confirmed"
        : "contradicted",
      `keys: ${Object.keys(sessionBody).join(", ")}`,
    );

    const chargeStatus = await sandbox.request(
      "GET",
      `/v1/payments/charges/${checkout.checkoutId}`,
    );
    record(
      "charge-status on a checkout id",
      "Does GET /v1/payments/charges/{id} accept a checkout id, and does it publish settlement_currency?",
      chargeStatus.ok && "settlement_currency" in (chargeStatus.body as object)
        ? "confirmed"
        : chargeStatus.ok
          ? "inconclusive"
          : "contradicted",
      `status=${chargeStatus.status} body=${JSON.stringify(chargeStatus.body).slice(0, 400)}`,
    );
  }

  // ---------------------------------------------------------------------
  // 5. Payout quotes (F9)
  // ---------------------------------------------------------------------
  const quote = await sandbox.request("POST", "/v1/payouts/quotes", {
    from_currency: "USD",
    to_currency: "NGN",
    amount: "10.00",
  });
  record(
    "payout quote",
    "Does the quote endpoint the SDK calls exist and return quote_id/from_amount/to_amount?",
    quote.ok && "quote_id" in (quote.body as object) ? "confirmed" : "contradicted",
    `status=${quote.status} body=${JSON.stringify(quote.body).slice(0, 400)}`,
  );

  // ---------------------------------------------------------------------
  // 6. Webhook endpoints (needed to verify signatures for real)
  // ---------------------------------------------------------------------
  const endpoints = await sandbox.request("GET", "/v1/webhooks/endpoints");
  record(
    "webhook endpoint access",
    "Can the sandbox key manage webhook endpoints (needed to capture whsec_)?",
    endpoints.ok ? "confirmed" : "contradicted",
    `status=${endpoints.status} body=${JSON.stringify(endpoints.body).slice(0, 400)}`,
  );

  const events = await sandbox.request("GET", "/v1/webhooks/events?limit=5");
  const eventsBody = events.body as { items?: ReadonlyArray<{ event_type: string }>; total?: number };
  record(
    "webhook event history",
    "Are past deliveries retrievable (so signatures can be verified without a tunnel)?",
    events.ok ? "confirmed" : "contradicted",
    `status=${events.status} total=${String(eventsBody.total)} types=${
      (eventsBody.items ?? []).map((item) => item.event_type).join(", ") || "none"
    }`,
  );

  // ---------------------------------------------------------------------
  // 7. Payout destination kinds (F7)
  // ---------------------------------------------------------------------
  const destination = await sandbox.request("POST", "/v1/payouts/destinations", {
    name: `${PREFIX}-bank-${stamp}`,
    currency: "NGN",
    account_number: "0123456789",
    bank_code: "058",
  });
  const destinationBody = destination.body as { id?: string; status?: string; is_usable?: boolean };
  record(
    "bank payout destination",
    "Does a new destination come back pending_review and unusable, as TransferRecipient.status now reports?",
    destinationBody.status === "pending_review" ? "confirmed" : "inconclusive",
    `status=${destination.status} id=${String(destinationBody.id)} review=${String(destinationBody.status)} usable=${String(destinationBody.is_usable)}`,
  );

  const momo = await sandbox.request("POST", "/v1/payouts/destinations", {
    name: `${PREFIX}-momo-${stamp}`,
    currency: "GHS",
    type: "mobile_money",
    phone_number: "+233201234567",
    mobile_provider: "MTN",
  });
  record(
    "mobile-money destination",
    "Does the mobile_money kind the SDK exposes get accepted with phone_number/mobile_provider?",
    momo.ok ? "confirmed" : "contradicted",
    `status=${momo.status} body=${JSON.stringify(momo.body).slice(0, 400)}`,
  );

  // ---------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------
  const contradicted = results.filter((result) => result.verdict === "contradicted");
  console.log("─".repeat(70));
  console.log(
    `Probes: ${results.length} · confirmed ${results.filter((r) => r.verdict === "confirmed").length}` +
      ` · inconclusive ${results.filter((r) => r.verdict === "inconclusive").length}` +
      ` · contradicted ${contradicted.length}`,
  );
  if (contradicted.length > 0) {
    console.log("\nContradictions (SDK assumption does not match the provider):");
    for (const result of contradicted) {
      console.log(`  ✗ ${result.name}: ${result.detail}`);
    }
  }
  console.log(`\nCreated objects are prefixed "${PREFIX}" for later cleanup.`);
  process.exit(contradicted.length === 0 ? 0 : 1);
}

/**
 * Creates a fixed-price product in the given currency and reads back the wire
 * amount. Bachs returns prices as decimal strings at the currency's precision,
 * so a zero-decimal currency coming back as "5000" (not "5000.00") is the
 * evidence debt #21 needs.
 */
async function probeCurrencyPrecision(
  currency: string,
): Promise<{ verdict: ProbeResult["verdict"]; detail: string }> {
  const created = await sandbox.request("POST", "/v1/products", {
    name: `${PREFIX}-${currency}-${stamp}`,
    price: { currency, amount: "5000", price_type: "fixed" },
  });

  if (!created.ok) {
    return {
      verdict: "inconclusive",
      detail: `product creation failed (${created.status}): ${JSON.stringify(created.body).slice(0, 300)}`,
    };
  }

  const body = created.body as { id?: string; price?: { currency?: string; amount?: string } };
  const wireAmount = body.price?.amount;
  return {
    verdict: "inconclusive",
    detail:
      `sent "5000", stored ${JSON.stringify(wireAmount)} for ${String(body.price?.currency)} ` +
      `(product ${String(body.id)}). If it echoes "5000" the currency is zero-decimal; ` +
      `"5000.00" means two-decimal.`,
  };
}

async function createCheckout(): Promise<{ checkoutId: string } | undefined> {
  const created = await sandbox.request("POST", "/v1/checkout-sessions", {
    pricing: { currency: "NGN", amount: "100.00", price_type: "fixed" },
    reference: `${PREFIX}-${stamp}`,
    customer: { email: "sdk-probe@example.com", name: "SDK Probe" },
    success_url: "https://example.com/success",
    cancel_url: "https://example.com/cancel",
  });

  if (!created.ok) {
    console.log(`? checkout creation failed (${created.status}): ${JSON.stringify(created.body)}\n`);
    return undefined;
  }

  const body = created.body as { checkout_id?: string; checkout_url?: string };
  console.log(`  (checkout created: ${String(body.checkout_id)} → ${String(body.checkout_url)})\n`);
  return body.checkout_id ? { checkoutId: body.checkout_id } : undefined;
}

await main();
