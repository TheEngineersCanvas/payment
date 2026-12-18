import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Clock } from "../../../application/ports/clock.js";
import { parseBachsWebhook } from "./bachs-webhook.js";

const SECRET = "whsec_test_123";
const NOW = new Date("2026-10-15T12:00:00.000Z");
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

const clock: Clock = { now: () => NOW };

function sign(timestamp: number, body: string, secret = SECRET): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`, "utf8").digest("hex");
}

function envelope(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: "evt_3ab4e0d5d27445cf8a52ab3d8cb8f0b1",
    type: "collection.succeeded",
    created_at: "2026-10-15T11:59:00.000000+00:00",
    organization_id: "acct_7KpQ2mNv4XbR9dLc",
    data: { charge_id: "ch_1a2b3c4d5e6f", reference: "ORD-2026-1041", amount: "75000.00", currency: "NGN" },
    ...overrides,
  });
}

function parse(headers: Record<string, string>, body: string) {
  return parseBachsWebhook(headers, body, { webhookSecret: SECRET }, clock);
}

describe("parseBachsWebhook", () => {
  it("verifies the original X-Bachs-Signature/X-Bachs-Timestamp pair", () => {
    const body = envelope();
    const result = parse(
      {
        "x-bachs-timestamp": String(NOW_SECONDS),
        "x-bachs-signature": sign(NOW_SECONDS, body),
      },
      body,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.type).toBe("payment.succeeded");
    expect(result.value.originalType).toBe("collection.succeeded");
    expect(result.value.provider).toBe("bachs");
    expect(result.value.id).toBe("evt_3ab4e0d5d27445cf8a52ab3d8cb8f0b1");
    expect(result.value.createdAt.toISOString()).toBe("2026-10-15T11:59:00.000Z");
  });

  it("verifies X-Bachs-Signature-V2", () => {
    const body = envelope();
    const result = parse(
      { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` },
      body,
    );

    expect(result.ok).toBe(true);
  });

  it("accepts a delivery when any v1 signature matches (secret rotation)", () => {
    const body = envelope();
    const rotated = `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body, "whsec_old")},v1=${sign(NOW_SECONDS, body)}`;
    const result = parse({ "x-bachs-signature-v2": rotated }, body);

    expect(result.ok).toBe(true);
  });

  it("rejects a delivery signed with a different secret", () => {
    const body = envelope();
    const result = parse(
      { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body, "whsec_other")}` },
      body,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe("Invalid Bachs webhook signature");
  });

  it("rejects a stale timestamp", () => {
    const staleSeconds = NOW_SECONDS - 3600;
    const body = envelope();
    const result = parse(
      { "x-bachs-signature-v2": `t=${staleSeconds},v1=${sign(staleSeconds, body)}` },
      body,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe("Bachs webhook timestamp is outside the tolerance window");
  });

  it("honours a configurable tolerance", () => {
    const olderSeconds = NOW_SECONDS - 120;
    const body = envelope();
    const signature = sign(olderSeconds, body);

    const strict = parseBachsWebhook(
      { "x-bachs-signature-v2": `t=${olderSeconds},v1=${signature}` },
      body,
      { webhookSecret: SECRET, toleranceSeconds: 60 },
      clock,
    );
    const relaxed = parseBachsWebhook(
      { "x-bachs-signature-v2": `t=${olderSeconds},v1=${signature}` },
      body,
      { webhookSecret: SECRET, toleranceSeconds: 600 },
      clock,
    );

    expect(strict.ok).toBe(false);
    expect(relaxed.ok).toBe(true);
  });

  it("rejects a tampered body", () => {
    const body = envelope();
    const signature = sign(NOW_SECONDS, body);
    const tampered = body.replace("75000.00", "750000.00");

    const result = parse({ "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${signature}` }, tampered);
    expect(result.ok).toBe(false);
  });

  it("rejects missing signature headers", () => {
    const body = envelope();
    expect(parse({}, body).ok).toBe(false);
    expect(parse({ "x-bachs-signature-v2": `t=${NOW_SECONDS}` }, body).ok).toBe(false);
  });

  it("rejects a missing signing secret before looking at the payload", () => {
    const body = envelope();
    const result = parseBachsWebhook({}, body, { webhookSecret: "" }, clock);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toContain("signing secret");
  });

  it("rejects invalid JSON", () => {
    const body = "{not-json";
    const result = parse(
      { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` },
      body,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe("Invalid webhook body: not valid JSON");
  });

  it("rejects a body without an event id or type", () => {
    const body = JSON.stringify({ data: {} });
    const result = parse(
      { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` },
      body,
    );
    expect(result.ok).toBe(false);
  });

  it("looks up headers case-insensitively", () => {
    const body = envelope();
    const result = parse({ "X-Bachs-Signature-V2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` }, body);
    expect(result.ok).toBe(true);
  });

  it("keeps unrecognised event types as unknown with the original preserved", () => {
    const body = envelope({ type: "some.future.event" });
    const result = parse(
      { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` },
      body,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.type).toBe("unknown");
    expect(result.value.originalType).toBe("some.future.event");
  });

  it("exposes the raw envelope and the data payload", () => {
    const body = envelope();
    const result = parse(
      { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` },
      body,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.payload["charge_id"]).toBe("ch_1a2b3c4d5e6f");
    expect(result.value.raw["organization_id"]).toBe("acct_7KpQ2mNv4XbR9dLc");
  });
});

const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../tests/fixtures");

function realPayload(name: string): string {
  return readFileSync(resolve(FIXTURES, name), "utf-8").trimEnd();
}

/**
 * Deliveries captured from the live Bachs sandbox (2026-10-19). They carry
 * details the published docs do not spell out — uppercase `status`, `charge_id`
 * instead of `payment_id`, and `settlement_amount: "None"` — so parsing them is
 * the only way to know the mapper survives a real payload.
 *
 * The endpoint secret from that sandbox is not committed; each case is re-signed
 * with a test secret, which still exercises the real body bytes.
 */
describe("parseBachsWebhook — real captured deliveries", () => {
  const cases: ReadonlyArray<readonly [string, string]> = [
    ["bachs-webhook-collection-succeeded.json", "payment.succeeded"],
    ["bachs-webhook-checkout-completed.json", "checkout.completed"],
    ["bachs-webhook-customer.created.json", "customer.created"],
    ["bachs-webhook-refund.created.json", "refund.initiated"],
  ];

  for (const [file, expectedType] of cases) {
    it(`parses ${file} and maps it to ${expectedType}`, () => {
      const body = realPayload(file);
      const result = parse(
        {
          "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}`,
        },
        body,
      );

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.type).toBe(expectedType);
      expect(result.value.originalType).toBe(JSON.parse(body).type);
      expect(result.value.id).toBe(JSON.parse(body).id);
      expect(Number.isNaN(result.value.createdAt.getTime())).toBe(false);
    });
  }

  it("keeps the provider payload byte-for-byte", () => {
    const body = realPayload("bachs-webhook-collection-succeeded.json");
    const result = parse(
      { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` },
      body,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // `settlement_amount` is the literal string "None" in the real payload;
    // the webhook layer must pass it through rather than money-parse it.
    const payload = result.value.payload as { charge_id?: string; settlement_amount?: string };
    expect(payload.charge_id).toBe("ch_e3dbf79d81d54d2bb5f20c25a69f02ab");
    expect(payload.settlement_amount).toBe("None");
  });

  it("maps the real refund.created delivery without inventing a currency", () => {
    const body = realPayload("bachs-webhook-refund.created.json");
    const result = parse(
      { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` },
      body,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.type).toBe("refund.initiated");
    expect(result.value.originalType).toBe("refund.created");
    expect(result.value.refund).toEqual({
      id: "rfnd_bOXOquy5myg6gHAL",
      paymentId: "ch_6f3827990f9d477884749431815e4ed8",
      providerId: "bachs",
      status: { kind: "processing" },
      reason: "SDK webhook fixture capture",
      reference: "sdk_refund_capture_1797606097",
    });
    expect(result.value.dispute).toBeUndefined();
  });
});

/**
 * Bachs' published examples for the four dispute webhook events. These are
 * documented samples, not live captures: the sandbox account has no disputes
 * and the trigger CLI cannot emit dispute events.
 */
describe("parseBachsWebhook — documented dispute samples", () => {
  const cases: ReadonlyArray<readonly [string, string, string]> = [
    ["bachs-webhook-dispute-created.json", "dispute.created", "needs_response"],
    ["bachs-webhook-dispute-updated.json", "dispute.updated", "under_review"],
    ["bachs-webhook-dispute-won.json", "dispute.won", "won"],
    ["bachs-webhook-dispute-lost.json", "dispute.lost", "lost"],
  ];

  for (const [file, expectedType, expectedStatus] of cases) {
    it(`parses ${file} into a typed dispute`, () => {
      const body = realPayload(file);
      const result = parse(
        { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` },
        body,
      );

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.type).toBe(expectedType);
      expect(result.value.originalType).toBe(expectedType);
      expect(result.value.dispute?.status.kind).toBe(expectedStatus);
      expect(result.value.dispute?.amount.currency).toBe("USD");
      expect(result.value.refund).toBeUndefined();
    });
  }

  it("keeps dispute.alert.created out of scope and leaves it unknown", () => {
    const body = JSON.stringify({
      id: "evt_alert",
      type: "dispute.alert.created",
      created_at: "2026-04-29T15:42:08.902000+00:00",
      data: { dispute_alert_id: "dal_6Yq2LmR8tVb3NcXe" },
    });
    const result = parse(
      { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` },
      body,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.type).toBe("unknown");
    expect(result.value.dispute).toBeUndefined();
  });

  it("still accepts a verified dispute with extra fields and no optional data", () => {
    const body = JSON.stringify({
      id: "evt_minimal_dispute",
      type: "dispute.updated",
      created_at: "2026-05-02T08:15:41.377000+00:00",
      data: {
        dispute_id: "dsp_minimal",
        amount: "5000.50",
        currency: "NGN",
        status: "closed",
        inquiry: false,
        future_field: { ignored: true },
      },
    });
    const result = parse(
      { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` },
      body,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.dispute).toEqual({
      id: "dsp_minimal",
      providerId: "bachs",
      amount: { amount: 500050, currency: "NGN" },
      status: { kind: "closed", resolvedAt: new Date("2026-05-02T08:15:41.377Z") },
      inquiry: false,
      createdAt: new Date("2026-05-02T08:15:41.377Z"),
      updatedAt: new Date("2026-05-02T08:15:41.377Z"),
    });
    expect((result.value.payload["future_field"] as Record<string, unknown>)["ignored"]).toBe(true);
  });

  it("still delivers a verified malformed dispute payload with raw data intact", () => {
    const body = JSON.stringify({
      id: "evt_bad_dispute",
      type: "dispute.updated",
      created_at: "2026-05-02T08:15:41.377000+00:00",
      data: { dispute_id: "dsp_bad", currency: "USD", status: "updated", inquiry: false },
    });
    const result = parse(
      { "x-bachs-signature-v2": `t=${NOW_SECONDS},v1=${sign(NOW_SECONDS, body)}` },
      body,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.dispute).toBeUndefined();
    expect(result.value.payload["dispute_id"]).toBe("dsp_bad");
  });
});
