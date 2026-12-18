import { describe, expect, it } from "vitest";
import { isFinalDisputeStatus, type DisputeStatus } from "./dispute-status.js";

describe("isFinalDisputeStatus", () => {
  const now = new Date("2026-05-21T09:30:11.000Z");

  it("treats won, lost, closed and prevented as terminal", () => {
    const terminal: ReadonlyArray<DisputeStatus> = [
      { kind: "won", resolvedAt: now },
      { kind: "lost", resolvedAt: now },
      { kind: "closed", resolvedAt: now },
      { kind: "prevented", resolvedAt: now },
    ];
    for (const status of terminal) {
      expect(isFinalDisputeStatus(status), status.kind).toBe(true);
    }
  });

  it("keeps needs_response, under_review and unknown non-terminal", () => {
    const open: ReadonlyArray<DisputeStatus> = [
      { kind: "needs_response" },
      { kind: "under_review" },
      { kind: "unknown", providerStatus: "awaiting_bank" },
    ];
    for (const status of open) {
      expect(isFinalDisputeStatus(status), status.kind).toBe(false);
    }
  });
});
