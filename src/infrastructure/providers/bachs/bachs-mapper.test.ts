import { describe, expect, it } from "vitest";
import type { Currency } from "../../../domain/money/currency.js";
import {
  mapBachsBankListResponse,
  mapBachsChannel,
  mapBachsCheckoutSession,
  mapBachsDestinationResponse,
  mapBachsDisputeWebhook,
  mapBachsPaymentListItem,
  mapBachsPaymentListResponse,
  mapBachsPaymentResponse,
  mapBachsPayoutListResponse,
  mapBachsPayoutResponse,
  mapBachsRefundResponse,
  mapBachsRefundWebhook,
  mapBachsWebhookEvent,
  normalizeBachsWebhookType,
} from "./bachs-mapper.js";
import type { BachsPaymentResponse } from "./bachs-types.js";

function payment(overrides: Partial<BachsPaymentResponse> = {}): BachsPaymentResponse {
  return {
    payment_id: "ch_1a2b3c4d5e6f",
    status: "succeeded",
    amount: "75000.00",
    currency: "NGN",
    created_at: "2026-02-22T12:00:00.000Z",
    updated_at: "2026-02-22T12:01:30.000Z",
    completed_at: "2026-02-22T12:01:30.000Z",
    ...overrides,
  };
}

describe("mapBachsPaymentResponse", () => {
  it("maps a succeeded payment to success with the paid timestamp", () => {
    const result = mapBachsPaymentResponse(payment());
    expect(result.status).toEqual({ kind: "success", paidAt: new Date("2026-02-22T12:01:30.000Z") });
    expect(result.amount).toEqual({ amount: 7500000, currency: "NGN" });
    expect(result.id).toBe("ch_1a2b3c4d5e6f");
    expect(result.providerId).toBe("bachs");
    expect(result.paidAt).toEqual(new Date("2026-02-22T12:01:30.000Z"));
  });

  it("treats accepted and overpaid as fulfilled", () => {
    for (const status of ["accepted", "overpaid"] as const) {
      expect(mapBachsPaymentResponse(payment({ status })).status.kind).toBe("success");
    }
  });

  it("maps created to initialized", () => {
    expect(mapBachsPaymentResponse(payment({ status: "created", completed_at: null })).status).toEqual({
      kind: "initialized",
    });
  });

  it("maps processing and underpaid to pending", () => {
    expect(mapBachsPaymentResponse(payment({ status: "processing" })).status).toEqual({ kind: "pending" });
    expect(mapBachsPaymentResponse(payment({ status: "underpaid" })).status).toEqual({ kind: "pending" });
  });

  it("maps failed with the provider message", () => {
    const result = mapBachsPaymentResponse(
      payment({ status: "failed", message: "Insufficient funds" }),
    );
    expect(result.status).toEqual({
      kind: "failed",
      reason: "Insufficient funds",
      failedAt: new Date("2026-02-22T12:01:30.000Z"),
    });
    expect(result.failureReason).toBe("Insufficient funds");
  });

  it("maps expired and cancelled to abandoned", () => {
    expect(mapBachsPaymentResponse(payment({ status: "expired" })).status).toEqual({ kind: "abandoned" });
    expect(mapBachsPaymentResponse(payment({ status: "cancelled" })).status).toEqual({ kind: "abandoned" });
  });

  it("maps refunds with the first refund id", () => {
    const result = mapBachsPaymentResponse(
      payment({ status: "partially_refunded", refunds: ["rfnd_4b9c2e7a1d35a0f81c62"] }),
    );
    expect(result.status).toEqual({
      kind: "refunded",
      refundedAt: new Date("2026-02-22T12:01:30.000Z"),
      refundId: "rfnd_4b9c2e7a1d35a0f81c62",
    });
  });

  it("falls back to pending for unknown statuses instead of fulfilling", () => {
    const unknownStatus = { ...payment(), status: "some_future_status" } as unknown as BachsPaymentResponse;
    expect(mapBachsPaymentResponse(unknownStatus).status).toEqual({ kind: "pending" });
  });

  it("computes fees and net amount in the charge currency", () => {
    const result = mapBachsPaymentResponse(
      payment({ fees: { amount: "1125.00", currency: "NGN" } }),
    );
    expect(result.fees).toEqual({ amount: 112500, currency: "NGN" });
    expect(result.netAmount).toEqual({ amount: 7387500, currency: "NGN" });
  });

  it("keeps a fee in another currency without a net amount", () => {
    const result = mapBachsPaymentResponse(
      payment({ fees: { amount: "0.59", currency: "USD" } }),
    );
    expect(result.fees).toEqual({ amount: 59, currency: "USD" });
    expect(result.netAmount).toBeUndefined();
  });

  it("drops a fee it cannot represent rather than failing the payment", () => {
    const result = mapBachsPaymentResponse(
      payment({ currency: "USD", amount: "29.00", fees: { amount: "0.59", currency: "USDT_TRC20" } }),
    );
    expect(result.fees).toBeUndefined();
    expect(result.amount).toEqual({ amount: 2900, currency: "USD" });
  });

  it("falls back to the payment id when the reference is null", () => {
    expect(mapBachsPaymentResponse(payment({ reference: null })).reference).toBe("ch_1a2b3c4d5e6f");
  });

  it("maps the customer and channel", () => {
    const result = mapBachsPaymentResponse(
      payment({ customer: { name: "Jane Doe", email: "jane@example.com" }, payment_method: "NGN_BANK_TRANSFER" }),
    );
    expect(result.customer.email).toBe("jane@example.com");
    expect(result.customer.name).toBe("Jane Doe");
    expect(result.channel).toBe("bank_transfer");
  });

  it("keeps primitive metadata and drops nested values", () => {
    const result = mapBachsPaymentResponse(
      payment({ meta: { order_id: "ORD-1", retries: 2, urgent: true, nested: { a: 1 } } }),
    );
    expect(result.metadata).toEqual({ order_id: "ORD-1", retries: 2, urgent: true });
  });
});

describe("mapBachsChannel", () => {
  it("maps corridors to channels", () => {
    expect(mapBachsChannel("OPAY")).toBe("opay");
    expect(mapBachsChannel("NGN_OPAY")).toBe("opay");
    expect(mapBachsChannel("MOMO_OPAY")).toBe("opay");
    expect(mapBachsChannel({ type: "ngn_opay" })).toBe("opay");
    expect(mapBachsChannel("CARD")).toBe("card");
    expect(mapBachsChannel("USD_CARD")).toBe("card");
    expect(mapBachsChannel("NGN_BANK_TRANSFER")).toBe("bank_transfer");
    expect(mapBachsChannel("MOMO_GHS")).toBe("mobile_money");
    expect(mapBachsChannel("CRYPTO")).toBe("crypto");
    expect(mapBachsChannel(null)).toBeUndefined();
    expect(mapBachsChannel("SOMETHING_ELSE")).toBeUndefined();
  });
});

describe("mapBachsCheckoutSession", () => {
  const base = {
    checkout_id: "chk_1M2N3o4P5q6R7s8T",
    status: "open" as const,
    amount: "50.00",
    currency: "USD",
    created_at: "2026-01-24T14:30:00.000Z",
    updated_at: "2026-01-24T14:30:00.000Z",
  };

  it("prefers the embedded charge when payment has been attempted", () => {
    const result = mapBachsCheckoutSession({
      ...base,
      status: "completed",
      charge: payment({ payment_id: "ch_abc123456", amount: "50.00", currency: "USD" }),
    });
    expect(result.id).toBe("ch_abc123456");
    expect(result.status.kind).toBe("success");
  });

  it("maps an open session to pending", () => {
    expect(mapBachsCheckoutSession({ ...base, payment_status: "requires_payment_method" }).status).toEqual({
      kind: "pending",
    });
  });

  it("maps a completed free checkout to success", () => {
    const result = mapBachsCheckoutSession({
      ...base,
      status: "completed",
      completed_at: "2026-01-24T14:35:00.000Z",
    });
    expect(result.status).toEqual({ kind: "success", paidAt: new Date("2026-01-24T14:35:00.000Z") });
  });

  it("maps expired and cancelled sessions to abandoned", () => {
    expect(mapBachsCheckoutSession({ ...base, status: "expired" }).status).toEqual({ kind: "abandoned" });
    expect(mapBachsCheckoutSession({ ...base, status: "cancelled" }).status).toEqual({ kind: "abandoned" });
  });

  it("maps a failed payment status to failed", () => {
    const result = mapBachsCheckoutSession({ ...base, payment_status: "failed" });
    expect(result.status.kind).toBe("failed");
  });

  it("reads customer details when no customer record exists", () => {
    const result = mapBachsCheckoutSession({
      ...base,
      customer: { id: null, email: null, name: null },
      customer_details: { email: "guest@example.com", name: "Guest" },
    });
    expect(result.customer.email).toBe("guest@example.com");
    expect(result.customer.name).toBe("Guest");
  });
});

describe("mapBachsPaymentListItem", () => {
  it("maps a list item and keeps the reference", () => {
    const result = mapBachsPaymentListItem({
      status: "succeeded",
      amount: "10.00",
      currency: "USD",
      customer_name: "Jane Doe",
      customer_email: "jane@example.com",
      reference: "order_9876",
      id: "chrg_1a2b3c4d5e",
      transaction_date: "2026-04-27T12:00:00Z",
      completed_at: "2026-04-27T12:00:05Z",
    });
    expect(result.id).toBe("chrg_1a2b3c4d5e");
    expect(result.amount).toEqual({ amount: 1000, currency: "USD" });
    expect(result.status.kind).toBe("success");
    expect(result.customer.email).toBe("jane@example.com");
  });

  it("maps pagination to a page with a next cursor", () => {
    const page = mapBachsPaymentListResponse({
      items: [
        {
          status: "succeeded",
          amount: "10.00",
          currency: "USD",
          customer_name: "Jane",
          customer_email: "jane@example.com",
          id: "chrg_1a2b3c4d5e",
        },
      ],
      pagination: { limit: 50, offset: 50, total: 75, next_cursor: "cur_100", has_more: true },
    });
    expect(page.page).toBe(2);
    expect(page.perPage).toBe(50);
    expect(page.total).toBe(75);
    expect(page.nextCursor).toBe("cur_100");
  });
});

describe("mapBachsRefundResponse", () => {
  const refund = {
    refund_id: "rfnd_4b9c2e7a1d35a0f81c62",
    charge_id: "ch_1a2b3c4d5e6f",
    reference: "refund_9876",
    status: "processing" as const,
    requested_amount: "29.00",
    created_at: "2026-04-27T12:00:00Z",
    updated_at: "2026-04-27T12:00:00Z",
  };

  it("maps processing, success and failed", () => {
    expect(mapBachsRefundResponse(refund, "USD" as Currency).status).toBe("processing");
    expect(mapBachsRefundResponse({ ...refund, status: "success", completed_at: "2026-04-28T12:00:00Z" }, "USD" as Currency)).toEqual(
      expect.objectContaining({ status: "succeeded", paymentId: "ch_1a2b3c4d5e6f" }),
    );
    expect(mapBachsRefundResponse({ ...refund, status: "failed" }, "USD" as Currency).status).toBe("failed");
  });

  it("maps the requested amount using the charge currency", () => {
    expect(mapBachsRefundResponse(refund, "USD" as Currency).amount).toEqual({ amount: 2900, currency: "USD" });
  });
});

describe("mapBachsRefundWebhook", () => {
  const created = new Date("2026-04-27T12:00:00.000Z");
  const data: Readonly<Record<string, unknown>> = {
    refund_id: "rfnd_4bK9c2Ea7d1Q5xZp",
    charge_id: "ch_1a2b3c4d5e6f",
    reference: "refund_9876",
    status: "processing",
    requested_amount: "100.00",
    refunded_amount: null,
    refund_fee_amount: "0",
    fee_bearer: "customer",
    reason: "Customer request",
  };

  it("maps the real Bachs shape without inventing a currency", () => {
    const result = mapBachsRefundWebhook(data, "refund.created", created);

    expect(result).toEqual({
      id: "rfnd_4bK9c2Ea7d1Q5xZp",
      paymentId: "ch_1a2b3c4d5e6f",
      providerId: "bachs",
      status: { kind: "processing" },
      reason: "Customer request",
      reference: "refund_9876",
    });
  });

  it("exposes Money only when the payload carries an explicit currency", () => {
    const result = mapBachsRefundWebhook(
      { ...data, requested_amount: "10.00", currency: "USD" },
      "refund.created",
      created,
    );
    expect(result?.amount).toEqual({ amount: 1000, currency: "USD" });
  });

  it("maps paid and failed outcomes from the payload status", () => {
    const completed = new Date("2026-04-28T10:00:00.000Z");
    const paid = mapBachsRefundWebhook(
      { ...data, status: "success", completed_at: completed.toISOString() },
      "refund.paid",
      created,
    );
    expect(paid?.status).toEqual({ kind: "succeeded", settledAt: completed });
    expect(paid?.completedAt).toEqual(completed);

    const failed = mapBachsRefundWebhook({ ...data, status: "failed" }, "refund.failed", created);
    expect(failed?.status).toEqual({
      kind: "failed",
      reason: "refund_failed",
      failedAt: created,
    });
  });

  it("uses the event timestamp when a terminal payload has no completed_at", () => {
    expect(
      mapBachsRefundWebhook({ ...data, status: "success" }, "refund.paid", created)?.status,
    ).toEqual({ kind: "succeeded", settledAt: created });
  });

  it("falls back to the event type when status is absent, but preserves unknown statuses", () => {
    const { status: _status, ...withoutStatus } = data;
    expect(mapBachsRefundWebhook(withoutStatus, "refund.paid", created)?.status).toEqual({
      kind: "succeeded",
      settledAt: created,
    });

    const unknown = mapBachsRefundWebhook(
      { ...data, status: "pending_review" },
      "refund.created",
      created,
    );
    expect(unknown?.status).toEqual({ kind: "processing" });
    expect(unknown?.providerStatus).toBe("pending_review");
  });

  it("drops an unrepresentable amount but keeps the verified refund", () => {
    const result = mapBachsRefundWebhook(
      { ...data, requested_amount: "10.00", currency: "USDT_TRC20" },
      "refund.created",
      created,
    );
    expect(result?.id).toBe("rfnd_4bK9c2Ea7d1Q5xZp");
    expect(result?.amount).toBeUndefined();
  });

  it("omits the typed view when identity fields are missing", () => {
    expect(mapBachsRefundWebhook({ ...data, refund_id: undefined }, "refund.created", created)).toBeUndefined();
    expect(mapBachsRefundWebhook({ ...data, charge_id: null }, "refund.created", created)).toBeUndefined();
  });
});

describe("mapBachsDisputeWebhook", () => {
  const createdAt = new Date("2026-04-27T12:00:00.000Z");
  const eventCreatedAt = new Date("2026-04-27T12:00:01.204Z");
  const updatedAt = new Date("2026-05-02T08:15:40.000Z");
  const data: Readonly<Record<string, unknown>> = {
    dispute_id: "dsp_3Hq8XvN2kLp7RtYc",
    charge_id: "ch_9f4c1d2e7b6a4f8e9c0d1a2b3c4d5e6f",
    amount: "120.00",
    currency: "USD",
    status: "needs_response",
    reason: "fraudulent",
    reason_description: "Other Fraud-Card Absent Environment (Visa 10.4)",
    inquiry: false,
    network_reason_code: "10.4",
    is_response_editable: true,
    response_deadline_at: "2026-05-08T23:59:59+00:00",
    created_at: createdAt.toISOString(),
    updated_at: updatedAt.toISOString(),
    charge_amount: "120.00",
    charge_currency: "USD",
  };

  it("maps a dispute with Money, inquiry state and deadline snapshot", () => {
    expect(mapBachsDisputeWebhook(data, "dispute.created", eventCreatedAt)).toEqual({
      id: "dsp_3Hq8XvN2kLp7RtYc",
      paymentId: "ch_9f4c1d2e7b6a4f8e9c0d1a2b3c4d5e6f",
      providerId: "bachs",
      amount: { amount: 12000, currency: "USD" },
      status: { kind: "needs_response" },
      reason: "fraudulent",
      inquiry: false,
      responseDeadlineAt: new Date("2026-05-08T23:59:59+00:00"),
      createdAt,
      updatedAt,
    });
  });

  it("uses the payload currency rather than assuming USD", () => {
    const result = mapBachsDisputeWebhook(
      { ...data, amount: "5000.50", currency: "NGN" },
      "dispute.created",
      eventCreatedAt,
    );
    expect(result?.amount).toEqual({ amount: 500050, currency: "NGN" });
  });

  it("maps won and lost outcomes with a resolution timestamp", () => {
    expect(
      mapBachsDisputeWebhook({ ...data, status: "won" }, "dispute.won", eventCreatedAt)?.status,
    ).toEqual({ kind: "won", resolvedAt: updatedAt });
    expect(
      mapBachsDisputeWebhook({ ...data, status: "lost" }, "dispute.lost", eventCreatedAt)?.status,
    ).toEqual({ kind: "lost", resolvedAt: updatedAt });
  });

  it("maps closed and prevented updates", () => {
    expect(
      mapBachsDisputeWebhook({ ...data, status: "closed" }, "dispute.updated", eventCreatedAt)?.status,
    ).toEqual({ kind: "closed", resolvedAt: updatedAt });
    expect(
      mapBachsDisputeWebhook({ ...data, status: "prevented" }, "dispute.updated", eventCreatedAt)?.status,
    ).toEqual({ kind: "prevented", resolvedAt: updatedAt });
  });

  it("keeps unknown statuses non-terminal with the raw provider status", () => {
    const result = mapBachsDisputeWebhook(
      { ...data, status: "awaiting_bank" },
      "dispute.updated",
      eventCreatedAt,
    );
    expect(result?.status).toEqual({ kind: "unknown", providerStatus: "awaiting_bank" });
  });

  it("preserves inquiry disputes and tolerates missing optional fields", () => {
    const {
      reason: _reason,
      response_deadline_at: _deadline,
      charge_id: _chargeId,
      created_at: _createdAt,
      updated_at: _updatedAt,
      ...minimal
    } = data;
    const result = mapBachsDisputeWebhook(
      { ...minimal, inquiry: true, future_field: { anything: true } },
      "dispute.updated",
      eventCreatedAt,
    );

    expect(result).toEqual({
      id: "dsp_3Hq8XvN2kLp7RtYc",
      providerId: "bachs",
      amount: { amount: 12000, currency: "USD" },
      status: { kind: "needs_response" },
      inquiry: true,
      createdAt: eventCreatedAt,
      updatedAt: eventCreatedAt,
    });
  });

  it("omits the typed view when a core field is missing or unrepresentable", () => {
    expect(mapBachsDisputeWebhook({ ...data, inquiry: undefined }, "dispute.created", eventCreatedAt)).toBeUndefined();
    expect(mapBachsDisputeWebhook({ ...data, amount: "none" }, "dispute.created", eventCreatedAt)).toBeUndefined();
    expect(mapBachsDisputeWebhook({ ...data, currency: "USDT_TRC20" }, "dispute.created", eventCreatedAt)).toBeUndefined();
    expect(mapBachsDisputeWebhook({ ...data, dispute_id: "" }, "dispute.created", eventCreatedAt)).toBeUndefined();
  });
});

describe("mapBachsPayoutResponse", () => {
  const payout = {
    id: "pay_4Xr9dLc0mNv7Kq2B",
    status: "pending" as const,
    amount: "5000.00",
    currency: "NGN",
    destination: "pd_7Kq2mNv4XbR9dLc0",
    reference: "payout-2026-08-07-001",
    created_at: "2026-08-07T14:30:00.000Z",
  };

  it("maps pending and processing", () => {
    expect(mapBachsPayoutResponse(payout, "unknown").status).toEqual({ kind: "pending" });
    expect(mapBachsPayoutResponse({ ...payout, status: "processing" }, "unknown").status).toEqual({ kind: "processing" });
  });

  it("maps completed to succeeded with the settled timestamp", () => {
    const result = mapBachsPayoutResponse(
      { ...payout, status: "completed", completed_at: "2026-08-07T15:00:00.000Z" },
      "unknown",
    );
    expect(result.status).toEqual({ kind: "succeeded", settledAt: new Date("2026-08-07T15:00:00.000Z") });
    expect(result.transferCode).toBe("pay_4Xr9dLc0mNv7Kq2B");
  });

  it("maps failed with the provider reason", () => {
    const result = mapBachsPayoutResponse(
      { ...payout, status: "failed", failure_reason: "Bank rejected the transfer" },
      "unknown",
    );
    expect(result.status).toEqual({
      kind: "failed",
      reason: "Bank rejected the transfer",
      failedAt: new Date("2026-08-07T14:30:00.000Z"),
    });
  });

  it("restores the destination as the recipient code", () => {
    expect(mapBachsPayoutResponse(payout, "unknown").recipient.code).toBe("pd_7Kq2mNv4XbR9dLc0");
  });

  it("maps payout lists with the requested page", () => {
    const page = mapBachsPayoutListResponse(
      { total: 3, items: [payout] },
      { page: 2, perPage: 25, now: new Date("2026-08-07T15:00:00.000Z") },
    );
    expect(page.page).toBe(2);
    expect(page.perPage).toBe(25);
    expect(page.total).toBe(3);
  });
});

describe("mapBachsDestinationResponse", () => {
  it("maps a destination to a transfer recipient", () => {
    const result = mapBachsDestinationResponse(
      {
        id: "pd_7Kq2mNv4XbR9dLc0",
        name: "Treasury",
        type: "bank_account",
        currency: "NGN",
        status: "pending_review",
        account_number: "0123456789",
        bank_code: "058",
        created_at: "2026-01-24T14:30:00.000Z",
      },
      { name: "Treasury", accountNumber: "0123456789", bankCode: "058", currency: "NGN" as Currency },
      new Date("2026-08-07T15:00:00.000Z"),
    );
    expect(result.code).toBe("pd_7Kq2mNv4XbR9dLc0");
    expect(result.accountNumber).toBe("0123456789");
    expect(result.bankCode).toBe("058");
    expect(result.status).toBe("pending_review");
  });
});

describe("mapBachsBankListResponse", () => {
  it("maps banks with the requested currency", () => {
    const banks = mapBachsBankListResponse(
      { country: "NG", banks: [{ name: "Providus Bank", code: "101" }] },
      "NGN" as Currency,
    );
    expect(banks).toEqual([{ code: "101", name: "Providus Bank", currency: "NGN" }]);
  });
});

describe("normalizeBachsWebhookType", () => {
  it("maps every documented event family", () => {
    const expectations: ReadonlyArray<readonly [string, string]> = [
      ["collection.succeeded", "payment.succeeded"],
      ["collection.failed", "payment.failed"],
      ["collection.underpaid", "payment.underpaid"],
      ["checkout.completed", "checkout.completed"],
      ["checkout.expired", "checkout.expired"],
      ["refund.created", "refund.initiated"],
      ["refund.paid", "refund.succeeded"],
      ["refund.failed", "refund.failed"],
      ["payout.created", "transfer.initiated"],
      ["payout.paid", "transfer.succeeded"],
      ["payout.failed", "transfer.failed"],
      ["customer.subscription.created", "subscription.created"],
      ["customer.subscription.updated", "subscription.updated"],
      ["customer.subscription.deleted", "subscription.canceled"],
      ["invoice.created", "invoice.created"],
      ["invoice.paid", "invoice.paid"],
      ["invoice.payment_failed", "invoice.payment_failed"],
      ["customer.created", "customer.created"],
      ["customer.updated", "customer.updated"],
      ["dispute.created", "dispute.created"],
      ["dispute.updated", "dispute.updated"],
      ["dispute.won", "dispute.won"],
      ["dispute.lost", "dispute.lost"],
      ["dispute.alert.created", "unknown"],
      ["conversion.completed", "conversion.completed"],
      ["payment_method.saved", "payment_method.saved"],
      ["account.updated", "unknown"],
    ];
    for (const [input, expected] of expectations) {
      expect(normalizeBachsWebhookType(input)).toBe(expected);
    }
  });
});

describe("mapBachsWebhookEvent", () => {
  it("builds a webhook event from the envelope", () => {
    const receivedAt = new Date("2026-10-15T12:00:00.000Z");
    const event = mapBachsWebhookEvent(
      {
        id: "evt_1a2b3c4d5e6f7g8h",
        type: "refund.paid",
        created_at: "2026-04-27T12:00:00.000000+00:00",
        data: { refund_id: "ref_1a2b3c4d5e" },
      },
      receivedAt,
    );
    expect(event.type).toBe("refund.succeeded");
    expect(event.originalType).toBe("refund.paid");
    expect(event.receivedAt).toBe(receivedAt);
    expect(event.payload["refund_id"]).toBe("ref_1a2b3c4d5e");
  });
});

describe("list-item channel shapes", () => {
  it("maps the corridor string the retrieve endpoint sends", () => {
    expect(mapBachsChannel("NGN_CARD")).toBe("card");
    expect(mapBachsChannel("NGN_OPAY")).toBe("opay");
    expect(mapBachsChannel("MOMO_GHS")).toBe("mobile_money");
  });

  it("maps the object list items send", () => {
    // Verified live: list items carry { type: "ngn_card", brand, last4 }.
    expect(mapBachsChannel({ type: "ngn_card" })).toBe("card");
    expect(mapBachsChannel({ type: "ngn_opay" })).toBe("opay");
    expect(mapBachsChannel({ type: "momo_ghs" })).toBe("mobile_money");
  });

  it("degrades unknown shapes to undefined instead of throwing", () => {
    expect(mapBachsChannel({})).toBeUndefined();
    expect(mapBachsChannel(null)).toBeUndefined();
    expect(mapBachsChannel("")).toBeUndefined();
  });
});
