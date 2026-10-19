import { describe, it, expect } from "vitest";
import {
  mapPaystackBankListResponse,
  mapPaystackCreateRecipientResponse,
  resolveTransferRecipient,
  mapPaystackTransferResponse,
  mapPaystackTransferListResponse,
} from "./paystack-transfer-mapper.js";
import { ProviderError } from "../../../errors/provider-error.js";
import type {
  PaystackBankListResponse,
  PaystackCreateRecipientResponse,
  PaystackRecipientData,
  PaystackTransferResponse,
  PaystackTransferListResponse,
} from "./paystack-transfer-types.js";
import type { TransferRecipient } from "../../../domain/transfer/transfer-recipient.js";

const NOW = new Date("2026-08-07T16:00:00.000Z");

/**
 * Shapes below are copied from the Paystack API reference
 * (https://paystack.com/docs/api/transfer/ and .../transfer-recipient/):
 * transfer and recipient objects use camelCase `createdAt`/`updatedAt` and a
 * full `recipient` object, which is exactly what a hand-written fixture got
 * wrong before.
 */
const RECIPIENT: PaystackRecipientData = {
  id: 19643784,
  name: "Abbey Baker",
  type: "nuban",
  currency: "NGN",
  description: null,
  metadata: null,
  domain: "test",
  details: {
    account_number: "0123456789",
    account_name: "Abbey Baker",
    bank_code: "058",
    bank_name: "Guaranty Trust Bank",
  },
  active: true,
  is_deleted: false,
  recipient_code: "RCP_rjs1szi4ax5hoeo",
  createdAt: "2021-10-21T11:08:04.000Z",
  updatedAt: "2023-03-29T08:39:39.000Z",
};

const TRANSFER: PaystackTransferResponse["data"] = {
  id: 451930323,
  integration: 463433,
  domain: "test",
  amount: 20000,
  currency: "NGN",
  source: "balance",
  reason: "Life go better for you",
  recipient: RECIPIENT,
  status: "success",
  transfer_code: "TRF_fpmd0l8uta8upow7",
  reference: "ge-bzrf8u8k2pygxrnqf",
  failures: null,
  transferred_at: null,
  createdAt: "2024-02-01T08:32:21.000Z",
  updatedAt: "2024-02-01T08:34:07.000Z",
  fee_charged: 1000,
  fees_breakdown: null,
};

function expectValidDates(transfer: {
  createdAt: Date;
  completedAt?: Date;
  status: { kind: string; settledAt?: Date; failedAt?: Date; reversedAt?: Date };
  recipient: TransferRecipient;
}): void {
  const candidates = [
    transfer.createdAt,
    transfer.completedAt,
    transfer.status.settledAt,
    transfer.status.failedAt,
    transfer.status.reversedAt,
    transfer.recipient.createdAt,
  ].filter((date): date is Date => date !== undefined);

  expect(candidates.length).toBeGreaterThan(0);
  for (const date of candidates) {
    expect(Number.isNaN(date.getTime())).toBe(false);
  }
}

describe("mapPaystackBankListResponse", () => {
  it("maps a bank list response", () => {
    const response: PaystackBankListResponse = {
      status: true,
      message: "Banks retrieved",
      data: [
        { id: 1, name: "Access Bank", code: "044", currency: "NGN", active: true },
        { id: 2, name: "GTBank", code: "058", currency: "NGN", active: true },
      ],
      meta: { next: null, perPage: 100 },
    };

    const banks = mapPaystackBankListResponse(response);
    expect(banks).toHaveLength(2);
    expect(banks[0]?.code).toBe("044");
    expect(banks[0]?.name).toBe("Access Bank");
    expect(banks[0]?.currency).toBe("NGN");
  });

  it("drops deactivated institutions", () => {
    const response: PaystackBankListResponse = {
      status: true,
      message: "Banks retrieved",
      data: [
        { id: 1, name: "Access Bank", code: "044", currency: "NGN", active: true },
        { id: 3, name: "Defunct Bank", code: "999", currency: "NGN", active: false },
      ],
    };

    const banks = mapPaystackBankListResponse(response);
    expect(banks.map((bank) => bank.code)).toEqual(["044"]);
  });

  it("throws ProviderError when status is false", () => {
    const response: PaystackBankListResponse = {
      status: false,
      message: "No banks found",
      data: null as unknown as PaystackBankListResponse["data"],
    };

    expect(() => mapPaystackBankListResponse(response)).toThrow(ProviderError);
    expect(() => mapPaystackBankListResponse(response)).toThrow("No banks found");
  });
});

describe("mapPaystackCreateRecipientResponse", () => {
  it("maps a recipient creation response", () => {
    const response: PaystackCreateRecipientResponse = {
      status: true,
      message: "Recipient created",
      data: RECIPIENT,
    };

    const recipient = mapPaystackCreateRecipientResponse(response, NOW);
    expect(recipient.code).toBe("RCP_rjs1szi4ax5hoeo");
    expect(recipient.name).toBe("Abbey Baker");
    expect(recipient.accountNumber).toBe("0123456789");
    expect(recipient.bankCode).toBe("058");
    expect(recipient.currency).toBe("NGN");
    expect(recipient.createdAt.toISOString()).toBe("2021-10-21T11:08:04.000Z");
  });

  it("tolerates the snake_case timestamps other endpoints use", () => {
    const response: PaystackCreateRecipientResponse = {
      status: true,
      message: "Recipient created",
      data: {
        ...RECIPIENT,
        createdAt: undefined,
        updatedAt: undefined,
        created_at: "2021-10-21T11:08:04.000Z",
        updated_at: "2021-10-21T11:08:04.000Z",
      },
    };

    expect(mapPaystackCreateRecipientResponse(response, NOW).createdAt.toISOString())
      .toBe("2021-10-21T11:08:04.000Z");
  });

  it("throws ProviderError when status is false", () => {
    const response: PaystackCreateRecipientResponse = {
      status: false,
      message: "Invalid account",
      data: null as unknown as PaystackCreateRecipientResponse["data"],
    };

    expect(() => mapPaystackCreateRecipientResponse(response, NOW)).toThrow(ProviderError);
  });
});

describe("mapPaystackTransferResponse", () => {
  it("maps a successful transfer with the embedded recipient", () => {
    const response: PaystackTransferResponse = {
      status: true,
      message: "Transfer retrieved",
      data: TRANSFER,
    };

    const transfer = mapPaystackTransferResponse(response, NOW);

    expect(transfer.id).toBe("451930323");
    expect(transfer.status).toEqual({
      kind: "succeeded",
      settledAt: new Date("2024-02-01T08:34:07.000Z"),
    });
    expect(transfer.amount.amount).toBe(20000);
    expect(transfer.reference).toBe("ge-bzrf8u8k2pygxrnqf");
    expect(transfer.reason).toBe("Life go better for you");
    expect(transfer.transferCode).toBe("TRF_fpmd0l8uta8upow7");
    expect(transfer.fee?.amount).toBe(1000);
    expect(transfer.fee?.currency).toBe("NGN");
    expect(transfer.recipient.code).toBe("RCP_rjs1szi4ax5hoeo");
    expect(transfer.recipient.name).toBe("Abbey Baker");
    expect(transfer.recipient.accountNumber).toBe("0123456789");
    expect(transfer.recipient.bankCode).toBe("058");
    expect(transfer.recipient.createdAt.toISOString()).toBe("2021-10-21T11:08:04.000Z");
    expectValidDates(transfer);
  });

  it("flags an OTP transfer as requiring action", () => {
    const response: PaystackTransferResponse = {
      status: true,
      message: "Transfer requires OTP to continue",
      data: { ...TRANSFER, status: "otp", transferred_at: null },
    };

    const transfer = mapPaystackTransferResponse(response, NOW);
    expect(transfer.status).toEqual({ kind: "pending", requiresAction: true });
  });

  it("maps a failed transfer response", () => {
    const response: PaystackTransferResponse = {
      status: true,
      message: "Transfer record",
      data: {
        ...TRANSFER,
        status: "failed",
        reason: "Insufficient funds",
        transferred_at: null,
      },
    };

    const transfer = mapPaystackTransferResponse(response, NOW);
    expect(transfer.status.kind).toBe("failed");
    expect(transfer.failureReason).toBe("Insufficient funds");
    if (transfer.status.kind === "failed") {
      expect(transfer.status.failedAt.toISOString()).toBe("2024-02-01T08:34:07.000Z");
    }
    expectValidDates(transfer);
  });

  it("maps a reversed transfer response", () => {
    const response: PaystackTransferResponse = {
      status: true,
      message: "Transfer reversed",
      data: { ...TRANSFER, status: "reversed", transferred_at: null },
    };

    const transfer = mapPaystackTransferResponse(response, NOW);
    expect(transfer.status).toEqual({
      kind: "reversed",
      reversedAt: new Date("2024-02-01T08:34:07.000Z"),
    });
    expectValidDates(transfer);
  });

  it("prefers the recipient hint when the response carries only an id", () => {
    const hint: TransferRecipient = {
      code: "RCP_abc123",
      name: "John Doe",
      accountNumber: "0123456789",
      bankCode: "044",
      currency: "NGN" as TransferRecipient["currency"],
      createdAt: NOW,
      metadata: Object.freeze({}),
    };

    const response: PaystackTransferResponse = {
      status: true,
      message: "Transfer has been queued",
      data: { ...TRANSFER, recipient: 56824902 },
    };

    const transfer = mapPaystackTransferResponse(response, NOW, hint);
    expect(transfer.recipient).toBe(hint);
  });

  it("falls back to a code-only stub when nothing can resolve the recipient", () => {
    const response: PaystackTransferResponse = {
      status: true,
      message: "Transfer has been queued",
      data: { ...TRANSFER, recipient: 56824902 },
    };

    const transfer = mapPaystackTransferResponse(response, NOW);
    expect(transfer.recipient.code).toBe("56824902");
    expect(transfer.recipient.name).toBe("unknown");
    expectValidDates(transfer);
  });

  it("throws ProviderError when status is false", () => {
    const response: PaystackTransferResponse = {
      status: false,
      message: "Recipient not found",
      data: null as unknown as PaystackTransferResponse["data"],
    };

    expect(() => mapPaystackTransferResponse(response, NOW)).toThrow(ProviderError);
  });
});

describe("mapPaystackTransferListResponse", () => {
  it("maps embedded recipients from a list response", () => {
    const response: PaystackTransferListResponse = {
      status: true,
      message: "Transfers retrieved",
      data: [
        TRANSFER,
        { ...TRANSFER, id: 14, status: "otp", reference: "acv_2", recipient: 28 },
      ],
      meta: { total: 2, skipped: 0, perPage: 50, page: 1, pageCount: 1 },
    };

    const page = mapPaystackTransferListResponse(response, NOW);

    expect(page.items).toHaveLength(2);
    expect(page.total).toBe(2);
    expect(page.items[0]?.recipient.name).toBe("Abbey Baker");
    expect(page.items[1]?.status).toEqual({ kind: "pending", requiresAction: true });
    for (const item of page.items) expectValidDates(item);
  });

  it("throws ProviderError when status is false", () => {
    const response: PaystackTransferListResponse = {
      status: false,
      message: "Invalid query",
      data: null as unknown as PaystackTransferListResponse["data"],
      meta: null as unknown as PaystackTransferListResponse["meta"],
    };

    expect(() => mapPaystackTransferListResponse(response, NOW)).toThrow(ProviderError);
  });
});

describe("resolveTransferRecipient", () => {
  it("maps an object recipient", () => {
    expect(resolveTransferRecipient(RECIPIENT, "NGN", NOW).code).toBe("RCP_rjs1szi4ax5hoeo");
  });

  it("returns a stub for a missing recipient", () => {
    const recipient = resolveTransferRecipient(null, "NGN", NOW);
    expect(recipient.code).toBe("unknown");
    expectValidDates({
      createdAt: NOW,
      status: { kind: "pending" },
      recipient,
    });
  });
});
