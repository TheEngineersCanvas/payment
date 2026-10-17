import { describe, it, expect } from "vitest";
import type { ExecutionContext } from "@nestjs/common";
import { WebhookRateLimitGuard } from "./webhook-rate-limit.guard.js";

function contextFor(ip: string): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ ip }) }),
  } as unknown as ExecutionContext;
}

describe("WebhookRateLimitGuard", () => {
  it("allows up to the limit, then rejects with 429", () => {
    const guard = new WebhookRateLimitGuard({ limit: 2, ttlMs: 60_000 });

    expect(guard.canActivate(contextFor("1.1.1.1"))).toBe(true);
    expect(guard.canActivate(contextFor("1.1.1.1"))).toBe(true);
    expect(() => guard.canActivate(contextFor("1.1.1.1"))).toThrow(/Too many/);
  });

  it("validates its options", () => {
    expect(() => new WebhookRateLimitGuard({ limit: 0, ttlMs: 1_000 })).toThrow(TypeError);
    expect(() => new WebhookRateLimitGuard({ limit: 1, ttlMs: 0 })).toThrow(TypeError);
  });

  it("keeps the bucket map bounded under a distributed flood", () => {
    const guard = new WebhookRateLimitGuard({ limit: 1, ttlMs: 60_000 });

    for (let i = 0; i < 10_500; i += 1) {
      const ip = `10.${Math.floor(i / 65_536)}.${Math.floor(i / 256) % 256}.${i % 256}`;
      guard.canActivate(contextFor(ip));
    }

    const buckets = (guard as unknown as { buckets: Map<string, unknown> }).buckets;
    expect(buckets.size).toBeLessThanOrEqual(10_000);

    // A fresh client is still served after the flood.
    expect(guard.canActivate(contextFor("192.168.1.1"))).toBe(true);
  });
});
