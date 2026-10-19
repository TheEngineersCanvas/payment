/**
 * Debug helper: opens a fresh sandbox checkout and dumps its form structure so
 * the automation selectors can be written against reality rather than guesses.
 *
 * Run:
 *   BACHS_SECRET_KEY=sk_sandbox_... bun run scripts/debug-checkout.ts
 */
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";
import { BachsSandbox } from "./bachs-sandbox.js";

const sandbox = new BachsSandbox();
const created = await sandbox.request("POST", "/v1/checkout-sessions", {
  pricing: { currency: "NGN", amount: "100.00", price_type: "fixed" },
  reference: `sdk-debug-${Date.now()}`,
  customer: { email: `sdk-debug-${Date.now()}@example.com`, name: "SDK Debug" },
  success_url: "https://example.com/success",
  cancel_url: "https://example.com/cancel",
});

const body = created.body as { checkout_url?: string; checkout_id?: string };
console.log("checkout:", body.checkout_id, body.checkout_url);

const executablePath = `${process.env["HOME"]}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;
const browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto(body.checkout_url!, { waitUntil: "domcontentloaded", timeout: 60_000 });
await page.waitForTimeout(3_000);

await page.screenshot({ path: "/tmp/opencode/checkout-01-initial.png", fullPage: true });
writeFileSync("/tmp/opencode/checkout-01.html", await page.content());

const toggle = page.locator(".sandbox-test-card__toggle").first();
if (await toggle.count()) {
  await toggle.click().catch(() => {});
  await page.waitForTimeout(500);
  await page.screenshot({ path: "/tmp/opencode/checkout-02-testcards.png", fullPage: true });
}

const cardTab = page.locator('[data-attr="method-tab-ngn_card"]').first();
if (await cardTab.count()) {
  await cardTab.click().catch(() => {});
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: "/tmp/opencode/checkout-03-card.png", fullPage: true });
  writeFileSync("/tmp/opencode/checkout-03.html", await page.content());
}

const fields = await page.evaluate(() => {
  const describe = (el: Element) => ({
    tag: el.tagName.toLowerCase(),
    type: (el as HTMLInputElement).type,
    name: el.getAttribute("name"),
    id: el.id,
    placeholder: el.getAttribute("placeholder"),
    autocomplete: el.getAttribute("autocomplete"),
    dataAttr: el.getAttribute("data-attr"),
    text: (el.textContent ?? "").trim().slice(0, 40),
    visible: (el as HTMLElement).offsetParent !== null,
  });
  return {
    inputs: [...document.querySelectorAll("input, select, textarea")].map(describe),
    buttons: [...document.querySelectorAll("button")].map(describe),
    testCardPanel: document.querySelector(".sandbox-test-card__panel")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 400),
  };
});

console.log(JSON.stringify(fields, null, 2));
await browser.close();
