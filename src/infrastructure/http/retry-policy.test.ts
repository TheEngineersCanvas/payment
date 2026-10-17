import { describe, it, expect } from "vitest";
import {
  computeRetryDelayMs,
  parseRetryAfterMs,
  DEFAULT_RETRY_DELAY_MS,
  MAX_RETRY_AFTER_MS,
  RETRY_JITTER_MS,
} from "./retry-policy.js";

describe("parseRetryAfterMs", () => {
  const now = Date.parse("2026-10-17T12:00:00.000Z");

  it("parses delta-seconds", () => {
    expect(parseRetryAfterMs("2", now)).toBe(2000);
    expect(parseRetryAfterMs("0", now)).toBe(0);
    expect(parseRetryAfterMs(" 30 ", now)).toBe(30_000);
  });

  it("parses an HTTP-date", () => {
    const future = new Date(now + 5_000).toUTCString();
    expect(parseRetryAfterMs(future, now)).toBe(5_000);
  });

  it("clamps a past HTTP-date to zero", () => {
    const past = new Date(now - 60_000).toUTCString();
    expect(parseRetryAfterMs(past, now)).toBe(0);
  });

  it("returns undefined for absent or invalid values", () => {
    expect(parseRetryAfterMs(undefined, now)).toBeUndefined();
    expect(parseRetryAfterMs("", now)).toBeUndefined();
    expect(parseRetryAfterMs("   ", now)).toBeUndefined();
    expect(parseRetryAfterMs("soon", now)).toBeUndefined();
    expect(parseRetryAfterMs("-5", now)).toBeUndefined();
  });
});

describe("computeRetryDelayMs", () => {
  it("honours Retry-After exactly", () => {
    expect(computeRetryDelayMs({ retryAfterMs: 2_000 })).toBe(2_000);
    expect(computeRetryDelayMs({ retryAfterMs: 0 })).toBe(0);
  });

  it("caps Retry-After above the ceiling", () => {
    expect(computeRetryDelayMs({ retryAfterMs: 120_000 })).toBe(MAX_RETRY_AFTER_MS);
  });

  it("jitters the default delay within the configured range", () => {
    expect(computeRetryDelayMs({ random: () => 0 })).toBe(DEFAULT_RETRY_DELAY_MS);
    expect(computeRetryDelayMs({ random: () => 0.999 })).toBe(
      DEFAULT_RETRY_DELAY_MS + Math.floor(0.999 * RETRY_JITTER_MS),
    );
  });

  it("never returns a negative delay", () => {
    expect(computeRetryDelayMs({ retryAfterMs: -1_000 })).toBe(0);
  });

  it("respects a custom ceiling", () => {
    expect(computeRetryDelayMs({ retryAfterMs: 5_000, maxDelayMs: 1_000 })).toBe(1_000);
  });
});
