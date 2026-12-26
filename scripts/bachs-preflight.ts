/**
 * Production readiness check for a Bachs + NGN integration.
 *
 * Answers "will this account/configuration work?" before a single real payment
 * is taken, and calls out the two things that differ between a test account and
 * a Naira-settling production account:
 *
 *   - the balance currency (NGN vs a converted USD balance), which decides the
 *     currency a partial refund must be issued in
 *   - the webhook endpoint, without which fulfilment never fires
 *
 * Run:
 *   BACHS_SECRET_KEY=sk_live_... BACHS_CONFIRM_LIVE=1 bun run bachs:preflight
 *   BACHS_SECRET_KEY=sk_live_... BACHS_CONFIRM_LIVE=1 bun run bachs:preflight -- --require-opay
 *
 * OPay is optional by default. `--require-opay` makes a missing or disabled
 * NGN_OPAY collection method a blocking failure.
 *
 * Exit codes: 0 = ready, 1 = a blocking problem, 2 = warnings only (with --strict).
 */
import { BachsSandbox } from "./bachs-sandbox.js";
import {
  opayPreflightLevel,
  preflightExitCode,
  type PreflightLevel,
} from "./bachs-preflight-opay.js";

const REQUIRED_EVENTS = [
  "collection.succeeded",
  "collection.failed",
  "checkout.completed",
  "refund.paid",
  "refund.failed",
] as const;

const RECOMMENDED_EVENTS = [
  "collection.underpaid",
  "checkout.expired",
  "refund.created",
  "payout.created",
  "payout.paid",
  "payout.failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
] as const;

interface Check {
  readonly name: string;
  readonly level: PreflightLevel;
  readonly detail: string;
}

const checks: Check[] = [];
const strict = process.argv.includes("--strict");
const requireOpay = process.argv.includes("--require-opay");

function record(name: string, level: Check["level"], detail: string): void {
  checks.push({ name, level, detail });
  const mark = level === "pass" ? "✓" : level === "warn" ? "!" : level === "fail" ? "✗" : "·";
  console.log(`${mark} ${name}\n   ${detail}\n`);
}

interface Account {
  id?: string;
  name?: string;
  country?: string;
  enabled_payment_methods?: Record<string, { enabled?: boolean }>;
  enabled_capabilities?: ReadonlyArray<string>;
  balance_currencies?: ReadonlyArray<string>;
  adaptive_pricing?: boolean;
  fee_handling?: string;
}

interface WebhookEndpoint {
  endpoint_id?: string;
  url?: string;
  enabled?: boolean;
  event_types?: ReadonlyArray<string>;
}

async function main(): Promise<void> {
  const secretKey = process.env["BACHS_SECRET_KEY"];
  if (!secretKey) {
    record("secret key", "fail", "BACHS_SECRET_KEY is not set");
    return;
  }

  const isLive = secretKey.startsWith("sk_live_");
  const isSandbox = secretKey.startsWith("sk_sandbox_");
  record(
    "secret key",
    isLive || isSandbox ? "pass" : "warn",
    `${isLive ? "live" : isSandbox ? "sandbox" : "unknown prefix"} key`,
  );

  // A live key must never be exercised by accident.
  if (isLive && process.env["BACHS_CONFIRM_LIVE"] !== "1") {
    record(
      "live guard",
      "fail",
      "This is a live key. Re-run with BACHS_CONFIRM_LIVE=1 to confirm you intend to check production.",
    );
    return;
  }

  const sandbox = new BachsSandbox({ secretKey });
  record("host", "pass", sandbox.host);

  // ------------------------------------------------------------------ account
  const accountResponse = await sandbox.request("GET", "/v1/accounts/me");
  if (!accountResponse.ok) {
    record("account", "fail", `GET /v1/accounts/me → ${accountResponse.status}`);
    return;
  }
  const account = accountResponse.body as Account;
  record(
    "account",
    "pass",
    `${account.name ?? "?"} (${account.id ?? "?"}) country=${account.country ?? "?"} fee_handling=${account.fee_handling ?? "?"}`,
  );

  // --------------------------------------------------------------- currencies
  const currencies = await sandbox.request("GET", "/v1/currencies/supported");
  const fiat = (currencies.body as { fiat?: ReadonlyArray<string> }).fiat ?? [];
  record(
    "NGN accepted",
    fiat.includes("NGN") ? "pass" : "fail",
    fiat.includes("NGN") ? `fiat: ${fiat.join(", ")}` : "NGN is not enabled for this account",
  );

  // --------------------------------------------------------------- collection
  const methods = account.enabled_payment_methods ?? {};
  const ngnCard = methods["NGN_CARD"]?.enabled === true;
  const ngnTransfer = methods["NGN_BANK_TRANSFER"]?.enabled === true;
  const ngnOpay = methods["NGN_OPAY"]?.enabled === true;
  record(
    "NGN collection methods",
    ngnCard || ngnTransfer ? "pass" : "fail",
    `NGN_CARD=${ngnCard} NGN_BANK_TRANSFER=${ngnTransfer}`,
  );
  record(
    "NGN OPay",
    opayPreflightLevel(ngnOpay, requireOpay),
    ngnOpay
      ? "NGN_OPAY=true"
      : requireOpay
        ? "NGN_OPAY is not enabled for this account (required by --require-opay)"
        : "NGN_OPAY is not enabled for this account (optional; pass --require-opay to require it)",
  );

  // ----------------------------------------------------------------- balances
  const balances = await sandbox.request("GET", "/v1/balances");
  const balanceList = (balances.body as { balances?: ReadonlyArray<{ currency: string }> }).balances ?? [];
  const balanceCurrencies = balanceList.map((entry) => entry.currency);
  const settlesInNgn = balanceCurrencies.includes("NGN");

  record(
    "settlement currency",
    settlesInNgn ? "pass" : "warn",
    settlesInNgn
      ? `balances: ${balanceCurrencies.join(", ")} — NGN charges settle in NGN; partial refunds must be issued in NGN`
      : `balances: ${balanceCurrencies.join(", ") || "none"} — NGN charges are converted, so charge.currency (NGN) ` +
        `differs from settlement_currency (${balanceCurrencies[0] ?? "?"}). The SDK reads the settlement currency ` +
        `and requires a partial refund in that currency. A production Naira account will normally settle in NGN.`,
  );

  if (account.adaptive_pricing === true) {
    record(
      "adaptive pricing",
      "warn",
      "Enabled: charges can be converted before settlement. Record both amount and settlementAmount for reporting.",
    );
  }

  // ---------------------------------------------------------------- webhooks
  const webhookSecret = process.env["BACHS_WEBHOOK_SECRET"];
  record(
    "webhook secret",
    webhookSecret?.startsWith("whsec_") ? "pass" : "fail",
    webhookSecret?.startsWith("whsec_")
      ? "whsec_... present"
      : "BACHS_WEBHOOK_SECRET is missing — webhook verification will fail every delivery",
  );

  const endpointsResponse = await sandbox.request("GET", "/v1/webhooks/endpoints");
  const endpoints = (endpointsResponse.body as { items?: ReadonlyArray<WebhookEndpoint> }).items ?? [];
  const enabled = endpoints.filter((endpoint) => endpoint.enabled !== false);

  if (enabled.length === 0) {
    record("webhook endpoint", "fail", "No enabled endpoint — Bachs has nowhere to deliver events");
  } else {
    for (const endpoint of enabled) {
      const subscribed = new Set(endpoint.event_types ?? []);
      const missingRequired = REQUIRED_EVENTS.filter((event) => !subscribed.has(event));
      const missingRecommended = RECOMMENDED_EVENTS.filter((event) => !subscribed.has(event));
      const urlIsHttps = (endpoint.url ?? "").startsWith("https://");

      record(
        `webhook endpoint ${endpoint.endpoint_id ?? "?"}`,
        missingRequired.length === 0 && urlIsHttps ? "pass" : "fail",
        `${endpoint.url ?? "?"}${urlIsHttps ? "" : " (not https)"} · ` +
          `${missingRequired.length === 0 ? "all required events" : `missing required: ${missingRequired.join(", ")}`}` +
          (missingRecommended.length > 0 ? ` · not subscribed: ${missingRecommended.join(", ")}` : ""),
      );
    }
  }

  // ------------------------------------------------------------- capabilities
  const capabilities = account.enabled_capabilities ?? [];
  for (const capability of ["ngn_card_collection", "bank_transfer"]) {
    record(
      `capability ${capability}`,
      capabilities.includes(capability) ? "pass" : "warn",
      capabilities.length > 0 ? capabilities.join(", ") : "none reported",
    );
  }

  // -------------------------------------------------------------- bank list
  const banks = await sandbox.request("GET", "/v1/reference/banks?country=NG");
  const bankCount = ((banks.body as { banks?: ReadonlyArray<unknown> }).banks ?? []).length;
  record(
    "NGN bank list",
    bankCount > 0 ? "pass" : "fail",
    `${bankCount} institutions`,
  );

  // ------------------------------------------------------------- go/no-go
  const failures = checks.filter((check) => check.level === "fail");
  const warnings = checks.filter((check) => check.level === "warn");

  console.log("─".repeat(72));
  console.log(
    `Preflight: ${checks.length} checks · ${checks.filter((c) => c.level === "pass").length} pass · ` +
      `${warnings.length} warn · ${failures.length} fail · ` +
      `${checks.filter((c) => c.level === "info").length} info`,
  );

  if (failures.length > 0) {
    console.log("\nBlocking:");
    for (const failure of failures) console.log(`  ✗ ${failure.name}: ${failure.detail}`);
  }
  if (warnings.length > 0) {
    console.log("\nReview:");
    for (const warning of warnings) console.log(`  ! ${warning.name}: ${warning.detail}`);
  }
  if (failures.length === 0 && warnings.length === 0) {
    console.log("\nReady for production traffic.");
  }
}

await main();
process.exit(preflightExitCode(checks, strict));
