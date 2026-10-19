/**
 * Third probe: settle the XOF/XAF exponent question, which is the one place the
 * SDK can be off by 100×.
 *
 * The SDK currently treats XOF and XAF as zero-decimal (`bachs-money.ts`). This
 * sends amounts whose decimal part would be *lost* under a zero-decimal
 * interpretation and reads back what Bachs stores.
 *
 * Run:
 *   BACHS_SECRET_KEY=sk_sandbox_... bun run scripts/probe-bachs-xof.ts
 */
import { BachsSandbox } from "./bachs-sandbox.js";

const sandbox = new BachsSandbox();
const stamp = new Date().toISOString().replace(/[:.]/g, "-");

interface Row {
  readonly currency: string;
  readonly sent: string;
  readonly stored: string | undefined;
  readonly error?: string;
}

async function createProduct(currency: string, amount: string): Promise<Row> {
  const created = await sandbox.request("POST", "/v1/products", {
    name: `sdk-probe-xof-${currency}-${amount}-${stamp}`,
    price: { currency, amount, price_type: "fixed" },
  });
  const body = created.body as { price?: { amount?: string }; detail?: string; error_code?: string };
  return {
    currency,
    sent: amount,
    stored: body.price?.amount,
    error: created.ok ? undefined : `${body.error_code ?? created.status}: ${body.detail ?? ""}`,
  };
}

const CASES: ReadonlyArray<{ currency: string; amount: string }> = [
  // A decimal part that a zero-decimal currency could not represent.
  { currency: "XOF", amount: "1234.56" },
  { currency: "XAF", amount: "1234.56" },
  // The same shape for a known two-decimal currency, as a control.
  { currency: "USD", amount: "1234.56" },
  // Large round amounts: under a zero-decimal reading, "1000" means 1000 CFA.
  // Under a two-decimal reading it means 10.00 CFA.
  { currency: "XOF", amount: "1000" },
  { currency: "XAF", amount: "1000" },
  { currency: "USD", amount: "1000" },
];

console.log(`XOF/XAF exponent probe → ${sandbox.host}\n`);
const rows: Row[] = [];
for (const testCase of CASES) {
  const row = await createProduct(testCase.currency, testCase.amount);
  rows.push(row);
  console.log(
    `  ${row.currency.padEnd(4)} sent ${row.sent.padEnd(9)} → stored ${JSON.stringify(row.stored)}` +
      `${row.error ? `  (${row.error})` : ""}`,
  );
}

console.log("\nReading:");
for (const row of rows) {
  if (!row.stored) continue;
  const hasFraction = row.stored.includes(".") && !row.stored.endsWith(".00");
  console.log(
    `  ${row.currency}: sent ${row.sent}, stored ${row.stored}` +
      (hasFraction ? " → the decimal part was PRESERVED (two-decimal currency)" : ""),
  );
}

const xofFractional = rows.find((row) => row.currency === "XOF" && row.sent === "1234.56");
const usdFractional = rows.find((row) => row.currency === "USD" && row.sent === "1234.56");
console.log(
  `\nVerdict: XOF "1234.56" stored as ${JSON.stringify(xofFractional?.stored)}; ` +
    `USD control stored as ${JSON.stringify(usdFractional?.stored)}.`,
);
if (xofFractional?.stored === usdFractional?.stored) {
  console.log(
    "XOF/XAF behave exactly like a two-decimal currency → the SDK's zero-decimal set is WRONG " +
      "and every XOF/XAF amount is currently sent at 1/100 of the intended value.",
  );
} else if (xofFractional?.stored === "1234") {
  console.log("XOF truncated the fraction → zero-decimal confirmed, the SDK is correct.");
} else {
  console.log("Inconclusive — read the rows above.");
}
