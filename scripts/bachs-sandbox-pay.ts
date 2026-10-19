/**
 * Completes a Bachs sandbox checkout in a real browser and returns the paid
 * charge.
 *
 * The hosted checkout is the only way to turn an open checkout session into a
 * paid charge — no API marks a checkout paid. The sandbox renders a "Test
 * cards" helper (card number, expiry, CVV) and a card tab, so a headless
 * Chromium can drive the same flow a customer would. Refunds and payouts can
 * then run against a genuine charge instead of a guessed fixture.
 *
 * Selectors come from the live page (`data-attr` hooks), not from assumptions;
 * run `bun run scripts/debug-checkout.ts` if the checkout UI changes.
 *
 * Run:
 *   BACHS_SECRET_KEY=sk_sandbox_... bun run scripts/bachs-sandbox-pay.ts
 */
import { chromium, type Page } from "playwright-core";
import { BachsSandbox } from "./bachs-sandbox.js";

const sandbox = new BachsSandbox();

export interface PaidCharge {
  readonly checkoutId: string;
  readonly chargeId: string;
  readonly checkoutUrl: string;
  readonly status: string;
  /** Present when the payment reached a terminal non-success state. */
  readonly failure?: string;
}

function chromiumPath(): string {
  if (process.env["CHROMIUM_PATH"]) return process.env["CHROMIUM_PATH"];
  const candidates = [
    `${process.env["HOME"]}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`,
    `${process.env["HOME"]}/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`,
  ];
  for (const candidate of candidates) {
    if (Bun.file(candidate).size > 0) return candidate;
  }
  throw new Error(
    "No cached Chromium found. Install one with `bunx playwright install chromium`, or set CHROMIUM_PATH.",
  );
}

interface TestCard {
  readonly number: string;
  readonly expiry: string;
  readonly cvv: string;
}

/** Scenario tabs the sandbox helper offers; `success` is the default. */
export type SandboxScenario =
  | "success"
  | "card declined"
  | "insufficient funds"
  | "expired card"
  | "processing error";

async function readTestCard(page: Page, scenario: SandboxScenario): Promise<TestCard> {
  const toggle = page.locator('[data-attr="testcard-toggle"]').first();
  if (await toggle.count()) await toggle.click().catch(() => {});

  if (scenario !== "success") {
    const option = page.locator(`[data-attr="testcard-scenario-option"]:has-text("${scenario}")`).first();
    if (await option.count()) {
      await option.click().catch(() => {});
      await page.waitForTimeout(300);
    }
  }

  const values = await page
    .locator('[data-attr="testcard-copy-value"]')
    .allInnerTexts()
    .catch(() => [] as string[]);

  const [number = "", expiry = "", cvv = ""] = values.map((value) => value.trim());
  return { number, expiry, cvv };
}

async function fillCard(page: Page, card: TestCard): Promise<void> {
  await page.locator('[data-attr="method-tab-ngn_card"], [data-attr="method-tab-usd_card"]').first().click();
  await page.waitForSelector('[data-attr="card-input-number"]', { timeout: 15_000 });

  await page.locator('[data-attr="card-input-number"]').fill(card.number);
  await page.locator('[data-attr="card-input-expiry"]').fill(card.expiry.replace("/", " / "));
  await page.locator('[data-attr="card-input-cvv"]').fill(card.cvv);
}

/**
 * Creates a checkout and pays it in the sandbox. Resolves once Bachs reports a
 * charge that is no longer `open` (which is what a refund needs).
 */
export async function paySandboxCheckout(options: {
  readonly amount?: string;
  readonly currency?: string;
  readonly scenario?: SandboxScenario;
} = {}): Promise<PaidCharge> {
  const amount = options.amount ?? "100.00";
  const currency = options.currency ?? "NGN";
  const scenario = options.scenario ?? "success";
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");

  const created = await sandbox.request("POST", "/v1/checkout-sessions", {
    pricing: { currency, amount, price_type: "fixed" },
    reference: `sdk-e2e-${stamp}`,
    customer: { email: `sdk-e2e-${stamp}@example.com`, name: "SDK E2E" },
    success_url: "https://example.com/success",
    cancel_url: "https://example.com/cancel",
  });

  if (!created.ok) {
    throw new Error(`checkout creation failed: ${created.status} ${JSON.stringify(created.body)}`);
  }

  const body = created.body as { checkout_id: string; checkout_url: string };
  const browser = await chromium.launch({
    executablePath: chromiumPath(),
    headless: true,
    args: ["--no-sandbox"],
  });

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    await page.goto(body.checkout_url, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForSelector('[data-attr="method-tab-ngn_card"], [data-attr="method-tab-usd_card"]', {
      timeout: 30_000,
    });

    const card = await readTestCard(page, scenario);
    if (!card.number) throw new Error("could not read the sandbox test card");
    await fillCard(page, card);
    await page.locator('[data-attr="pay-button-submit-ngn-card"], [data-attr="pay-button-submit-usd-card"]').first().click();

    const deadline = Date.now() + 90_000;
    let charge: { id: string; status: string } | undefined;
    while (Date.now() < deadline) {
      const payments = await sandbox.request("GET", "/v1/payments?limit=10");
      const items =
        (payments.body as {
          items?: ReadonlyArray<{
            id: string;
            status: string;
            source?: { checkout_id?: string; reference?: string };
          }>;
        }).items ?? [];
      // `checkout_id` is nested under `source` on list items, not top-level.
      const match = items.find((item) => item.source?.checkout_id === body.checkout_id);
      if (match && match.status !== "open") {
        charge = match;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }

    if (!charge) {
      const screenshot = "/tmp/opencode/checkout-failed.png";
      await page.screenshot({ path: screenshot, fullPage: true }).catch(() => {});
      throw new Error(`checkout did not produce a settled charge within 90s (screenshot: ${screenshot})`);
    }

    return {
      checkoutId: body.checkout_id,
      chargeId: charge.id,
      checkoutUrl: body.checkout_url,
      status: charge.status,
      ...(charge.status === "succeeded" ? {} : { failure: charge.status }),
    };
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  const paid = await paySandboxCheckout();
  console.log(JSON.stringify(paid, null, 2));
}
