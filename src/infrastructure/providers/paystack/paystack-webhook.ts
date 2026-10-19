import { HmacWebhookVerifier } from "../../webhook/hmac-webhook-verifier.js";
import type { PaystackWebhookEvent } from "./paystack-types.js";
import type { WebhookEvent } from "../../../domain/webhook/webhook-event.js";
import { ok, err, type Result } from "../../../shared/result/result.js";
import { WebhookValidationError } from "../../../errors/webhook-validation-error.js";
import { mapPaystackWebhookEvent } from "./paystack-mapper.js";

const SIGNATURE_HEADER = "x-paystack-signature";

/**
 * Paystack signs the raw body with HMAC-SHA512 and sends the digest in
 * `x-paystack-signature`. `signatureFallback` exists for callers that already
 * pulled the value out of the headers; the header always wins.
 */
export function parsePaystackWebhook(
  headers: Readonly<Record<string, string>>,
  rawBody: string,
  webhookSecret: string,
  now: Date,
  signatureFallback?: string,
): Result<WebhookEvent, WebhookValidationError> {
  const signature = findHeader(headers, SIGNATURE_HEADER) ?? signatureFallback;

  if (!signature) {
    return err(new WebhookValidationError("Missing x-paystack-signature header"));
  }

  const verifier = new HmacWebhookVerifier(webhookSecret, "sha512");
  if (!verifier.verify(rawBody, signature)) {
    return err(new WebhookValidationError("Invalid webhook signature"));
  }

  let payload: PaystackWebhookEvent;
  try {
    payload = JSON.parse(rawBody) as PaystackWebhookEvent;
  } catch {
    return err(new WebhookValidationError("Invalid webhook body: not valid JSON"));
  }

  if (!payload.event || !payload.data) {
    return err(new WebhookValidationError("Invalid webhook body: missing event or data"));
  }

  try {
    const event = mapPaystackWebhookEvent(payload, rawBody, now);
    return ok(event);
  } catch (e) {
    return err(new WebhookValidationError(
      `Failed to parse webhook payload: ${e instanceof Error ? e.message : String(e)}`,
    ));
  }
}

function findHeader(
  headers: Readonly<Record<string, string>>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      return headers[key];
    }
  }
  return undefined;
}
