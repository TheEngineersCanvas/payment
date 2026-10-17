import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { FetchHttpClient } from "../../src/infrastructure/http/fetch-http-client.js";
import { ProviderError, ProviderUnauthorizedError, ProviderRateLimitError } from "../../src/errors/provider-error.js";
import { ProviderUnavailableError } from "../../src/errors/provider-unavailable-error.js";
import { TimeoutError } from "../../src/errors/timeout-error.js";

/**
 * Transport behaviour of FetchHttpClient.
 *
 * `fetch` is stubbed: the client refuses plain-http URLs by design, and these
 * tests are about policy (redirects, Retry-After, retry scope), not TLS.
 */
interface FetchCall {
  readonly url: string;
  readonly init: RequestInit | undefined;
}

const originalFetch = globalThis.fetch;
let calls: FetchCall[] = [];
let handler: (call: FetchCall) => Promise<Response>;

beforeEach(() => {
  calls = [];
  handler = async () =>
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const call: FetchCall = { url: String(input), init };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("FetchHttpClient transport policy", () => {
  it("does not follow redirects and reports them as errors", async () => {
    handler = async () => new Response(null, { status: 302, headers: { location: "http://evil.example/" } });

    const result = await new FetchHttpClient({ provider: "paystack" }).send({
      method: "GET",
      url: "https://api.example.com/thing",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBeInstanceOf(ProviderError);
    expect(result.error.httpStatus).toBe(302);
    expect(result.error.message).toContain("redirect");
    expect(result.error.isRetryable).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init?.redirect).toBe("manual");
  });

  it("honours Retry-After on 429 instead of the default delay", async () => {
    handler = async () =>
      calls.length === 1
        ? json(429, { error: "slow down" }, { "retry-after": "0" })
        : json(200, { ok: true });

    const startedAt = Date.now();
    const result = await new FetchHttpClient({ provider: "bachs" }).send({
      method: "GET",
      url: "https://api.example.com/thing",
    });
    const elapsed = Date.now() - startedAt;

    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(2);
    // Retry-After: 0 means immediately; the default delay is 500ms+.
    expect(elapsed).toBeLessThan(200);
  });

  it("retries a 429 without Retry-After once and surfaces the rate-limit error", async () => {
    handler = async () => json(429, { error: "slow down" });

    const result = await new FetchHttpClient({ provider: "bachs" }).send({
      method: "GET",
      url: "https://api.example.com/thing",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBeInstanceOf(ProviderRateLimitError);
    expect(result.error.meta?.["retryAfterMs"]).toBeUndefined();
    expect(calls).toHaveLength(2);
  });

  it("reports the real status for a 403", async () => {
    handler = async () => json(403, { error: "nope" });

    const result = await new FetchHttpClient({ provider: "paystack" }).send({
      method: "GET",
      url: "https://api.example.com/thing",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBeInstanceOf(ProviderUnauthorizedError);
    expect(result.error.httpStatus).toBe(403);
    expect(result.error.providerCode).toBe("403");
  });

  it("retries a 5xx once for idempotent methods", async () => {
    handler = async () => json(500, { error: "boom" });

    const result = await new FetchHttpClient({ provider: "paystack" }).send({
      method: "GET",
      url: "https://api.example.com/thing",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBeInstanceOf(ProviderUnavailableError);
    expect(calls).toHaveLength(2);
  });

  it("never retries a mutating request", async () => {
    handler = async () => json(500, { error: "boom" });

    const result = await new FetchHttpClient({ provider: "paystack" }).send({
      method: "POST",
      url: "https://api.example.com/thing",
      body: JSON.stringify({ a: 1 }),
    });

    expect(result.ok).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("aborts on timeout and reports a TimeoutError", async () => {
    handler = (call) =>
      new Promise<Response>((_resolve, reject) => {
        call.init?.signal?.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      });

    const result = await new FetchHttpClient({ provider: "paystack" }).send({
      method: "POST",
      url: "https://api.example.com/thing",
      timeoutMs: 10,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBeInstanceOf(TimeoutError);
    expect(calls).toHaveLength(1);
  });
});
