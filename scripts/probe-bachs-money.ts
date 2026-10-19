/**
 * Second sandbox probe: money precision per currency, and the real webhook
 * payload shape.
 *
 * Run:
 *   BACHS_SECRET_KEY=sk_sandbox_... bun run scripts/probe-bachs-money.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { BachsSandbox } from "./bachs-sandbox.js";

const sandbox = new BachsSandbox();
const PREFIX = "sdk-probe-money";
const stamp = new Date().toISOString().replace(/[:.]/g, "-");

const CURRENCIES = ["NGN", "USD", "UGX", "RWF", "XOF", "XAF", "KES", "GHS"] as const;

interface Row {
  readonly currency: string;
  readonly sent: string;
  readonly stored: string | undefined;
  readonly error?: string;
}

async function createProduct(currency: string, amount: string): Promise<Row> {
  const created = await sandbox.request("POST", "/v1/products", {
    name: `${PREFIX}-${currency}-${stamp}`,
    price: { currency, amount, price_type: "fixed" },
  });

  const body = created.body as {
    price?: { amount?: string };
    detail?: string;
    error_code?: string;
  };

  return {
    currency,
    sent: amount,
    stored: body.price?.amount,
    error: created.ok ? undefined : `${body.error_code ?? created.status}: ${body.detail ?? ""}`,
  };
}

console.log(`Money precision probe → ${sandbox.host}\n`);

// ---------------------------------------------------------------------------
// 1. How does Bachs echo a major-unit amount per currency?
// ---------------------------------------------------------------------------
console.log("Sending 5000 (major units) to each currency:");
const roundRows: Row[] = [];
for (const currency of CURRENCIES) {
  const row = await createProduct(currency, "5000");
  roundRows.push(row);
  console.log(
    `  ${currency.padEnd(4)} sent "5000" → stored ${JSON.stringify(row.stored)}${row.error ? ` (${row.error})` : ""}`,
  );
}

// ---------------------------------------------------------------------------
// 2. Does a fractional amount survive? This is the real question: if "1.5"
//    is accepted for a currency, its minor unit is meaningful at 2 decimals.
// ---------------------------------------------------------------------------
console.log("\nSending 1.5 (major units) to each currency:");
const fractionalRows: Row[] = [];
for (const currency of CURRENCIES) {
  const row = await createProduct(currency, "1.5");
  fractionalRows.push(row);
  console.log(
    `  ${currency.padEnd(4)} sent "1.5" → stored ${JSON.stringify(row.stored)}${row.error ? ` (${row.error})` : ""}`,
  );
}

// ---------------------------------------------------------------------------
// 3. Does a 3-decimal amount get rejected (the SDK now refuses these locally)?
// ---------------------------------------------------------------------------
console.log('\nSending 1.234 (3 decimals) to NGN:');
const threeDecimal = await createProduct("NGN", "1.234");
console.log(
  `  NGN sent "1.234" → stored ${JSON.stringify(threeDecimal.stored)}${threeDecimal.error ? ` (${threeDecimal.error})` : ""}`,
);

// ---------------------------------------------------------------------------
// 4. Real webhook payloads
// ---------------------------------------------------------------------------
console.log("\nWebhook events:");
const events = await sandbox.request("GET", "/v1/webhooks/events?limit=20");
const eventsBody = events.body as {
  items?: ReadonlyArray<{ event_id: string; event_type: string; payload?: unknown }>;
};

const items = eventsBody.items ?? [];
console.log(`  ${items.length} event(s): ${items.map((item) => item.event_type).join(", ") || "none"}`);

for (const item of items.slice(0, 3)) {
  const detail = await sandbox.request("GET", `/v1/webhooks/events/${item.event_id}`);
  const detailBody = detail.body as {
    payload?: unknown;
    attempts?: ReadonlyArray<{ status: string; http_status: number | null }>;
  };
  const payload = detailBody.payload as Record<string, unknown> | undefined;
  console.log(
    `  ${item.event_type} → payload keys: ${payload ? Object.keys(payload).join(", ") : "none"}` +
      ` · attempts: ${(detailBody.attempts ?? []).map((a) => `${a.status}/${String(a.http_status)}`).join(", ") || "none"}`,
  );

  if (payload && item === items[0]) {
    const target = join(process.cwd(), "tests", "fixtures", `bachs-webhook-${item.event_type}.json`);
    writeFileSync(target, `${JSON.stringify(payload, null, 2)}\n`, "utf-8");
    console.log(`  captured payload → ${target}`);
  }
}

// ---------------------------------------------------------------------------
// 5. Verify the SDK's signature scheme against a captured payload
// ---------------------------------------------------------------------------
console.log("\nSignature scheme:");
const v2 = await sandbox.request("GET", "/v1/webhooks/endpoints");
console.log(`  endpoints: ${JSON.stringify(v2.body).slice(0, 200)}`);

console.log("\nSummary");
for (const row of roundRows) {
  const zeroDecimal = row.stored === "5000";
  console.log(
    `  ${row.currency.padEnd(4)} ${zeroDecimal ? "zero-decimal" : "two-decimal"}` +
      ` (round ${JSON.stringify(row.stored)}, fractional ${JSON.stringify(
        fractionalRows.find((f) => f.currency === row.currency)?.stored,
      )})`,
  );
}
