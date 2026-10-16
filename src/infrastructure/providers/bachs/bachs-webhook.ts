import { createHmac, timingSafeEqual } from "node:crypto";
import type { Clock } from "../../../application/ports/clock.js";
import type { WebhookEvent } from "../../../domain/webhook/webhook-event.js";
import { ok, err, type Result } from "../../../shared/result/result.js";
import { WebhookValidationError } from "../../../errors/webhook-validation-error.js";
import { mapBachsWebhookEvent } from "./bachs-mapper.js";
import type { BachsWebhookEnvelope } from "./bachs-types.js";

/**
 * Bachs signs every delivery with HMAC-SHA256 over `"{timestamp}.{rawBody}"`.
 *
 * Two headers carry the digest:
 * - `X-Bachs-Signature-V2`: `t={timestamp},v1={signature}` and, during a
 *   secret rotation, one `v1=` per valid secret. It is the preferred form.
 * - `X-Bachs-Signature` + `X-Bachs-Timestamp`: the original pair, still sent.
 *
 * The raw body must never be re-serialised before verification, and a stale
 * timestamp is rejected so a captured delivery cannot be replayed.
 */
export const BACHS_DEFAULT_TOLERANCE_SECONDS = 300;

const V2_HEADER = "x-bachs-signature-v2";
const SIGNATURE_HEADER = "x-bachs-signature";
const TIMESTAMP_HEADER = "x-bachs-timestamp";

export interface BachsWebhookConfig {
  readonly webhookSecret: string;
  readonly toleranceSeconds?: number;
}

export function parseBachsWebhook(
  headers: Readonly<Record<string, string>>,
  rawBody: string,
  config: BachsWebhookConfig,
  clock: Clock,
): Result<WebhookEvent, WebhookValidationError> {
  if (!config.webhookSecret) {
    return err(
      new WebhookValidationError(
        "Bachs webhook verification requires the endpoint signing secret (whsec_...)",
      ),
    );
  }

  const candidates = collectSignatures(headers);
  if (!candidates) {
    return err(new WebhookValidationError("Missing Bachs webhook signature headers"));
  }

  const nowSeconds = Math.floor(clock.now().getTime() / 1000);
  const tolerance = normalizeTolerance(config.toleranceSeconds);
  if (Math.abs(nowSeconds - candidates.timestamp) > tolerance) {
    return err(new WebhookValidationError("Bachs webhook timestamp is outside the tolerance window"));
  }

  const expected = sign(`${candidates.timestamp}.${rawBody}`, config.webhookSecret);
  const matched = candidates.signatures.some((signature) => constantTimeEquals(signature, expected));
  if (!matched) {
    return err(new WebhookValidationError("Invalid Bachs webhook signature"));
  }

  let envelope: BachsWebhookEnvelope;
  try {
    envelope = JSON.parse(rawBody) as BachsWebhookEnvelope;
  } catch {
    return err(new WebhookValidationError("Invalid webhook body: not valid JSON"));
  }

  if (!envelope.id || !envelope.type) {
    return err(new WebhookValidationError("Invalid webhook body: missing event id or type"));
  }

  try {
    return ok(mapBachsWebhookEvent(envelope, clock.now()));
  } catch (e) {
    return err(
      new WebhookValidationError(
        `Failed to parse Bachs webhook payload: ${e instanceof Error ? e.message : String(e)}`,
      ),
    );
  }
}

interface SignatureCandidates {
  readonly timestamp: number;
  readonly signatures: ReadonlyArray<string>;
}

function collectSignatures(
  headers: Readonly<Record<string, string>>,
): SignatureCandidates | undefined {
  const v2 = findHeader(headers, V2_HEADER);
  if (v2) {
    const parsed = parseSignatureV2(v2);
    if (parsed) return parsed;
  }

  const signature = findHeader(headers, SIGNATURE_HEADER);
  const timestamp = findHeader(headers, TIMESTAMP_HEADER);
  if (!signature || !timestamp) return undefined;

  const seconds = Number.parseInt(timestamp, 10);
  if (!Number.isFinite(seconds)) return undefined;

  return { timestamp: seconds, signatures: [signature] };
}

/** `t=123,v1=abc,v1=def` — every `v1=` is a candidate during rotation. */
function parseSignatureV2(header: string): SignatureCandidates | undefined {
  let timestamp: number | undefined;
  const signatures: string[] = [];

  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === "t") {
      const seconds = Number.parseInt(value, 10);
      if (Number.isFinite(seconds)) timestamp = seconds;
    } else if (key === "v1" && value.length > 0) {
      signatures.push(value);
    }
  }

  if (timestamp === undefined || signatures.length === 0) return undefined;
  return { timestamp, signatures };
}

function normalizeTolerance(configured: number | undefined): number {
  if (configured === undefined || !Number.isFinite(configured) || configured <= 0) {
    return BACHS_DEFAULT_TOLERANCE_SECONDS;
  }
  return configured;
}

function sign(message: string, secret: string): string {
  return createHmac("sha256", secret).update(message, "utf8").digest("hex");
}

function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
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
