import { describe, it, expect } from "vitest";
import { MockHttpClient } from "./mock-http-client.js";

describe("MockHttpClient", () => {
  it("matches by exact method and URL first", async () => {
    const http = new MockHttpClient();
    http.on("POST", "https://api.paystack.co/transaction/initialize", {
      status: 200,
      body: '{"ok":true}',
    });

    const result = await http.send({
      method: "POST",
      url: "https://api.paystack.co/transaction/initialize",
    });

    expect(result.ok).toBe(true);
  });

  it("does not let a full-URL stub answer unrelated requests", async () => {
    // Regression: the fallback pattern used to be split on every colon, so a
    // `https://…` stub reduced to the pattern `"https"` and matched everything.
    const http = new MockHttpClient();
    http.on("POST", "https://api.paystack.co/transaction/initialize", {
      status: 200,
      body: '{"ok":true}',
    });

    const result = await http.send({
      method: "GET",
      url: "https://api.paystack.co/transaction/verify/order-9001",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toContain("No mock response");
  });

  it("keeps the documented substring fallback within one scheme/host", async () => {
    const http = new MockHttpClient();
    http.on("GET", "transaction/verify", { status: 200, body: '{"ok":true}' });

    const result = await http.send({
      method: "GET",
      url: "https://api.paystack.co/transaction/verify/order-9001",
    });

    expect(result.ok).toBe(true);
  });

  it("records requests and clears them on reset", async () => {
    const http = new MockHttpClient();
    http.on("GET", "https://api.paystack.co/bank", { status: 200, body: "{}" });

    await http.send({ method: "GET", url: "https://api.paystack.co/bank" });
    expect(http.getRequests()).toHaveLength(1);

    http.reset();
    expect(http.getRequests()).toHaveLength(0);
    expect(
      await http.send({ method: "GET", url: "https://api.paystack.co/bank" }),
    ).toMatchObject({ ok: false });
  });

  it("turns a stubbed error status into a typed provider error", async () => {
    const http = new MockHttpClient();
    http.on("GET", "https://api.paystack.co/transaction", { status: 500, body: "{}" });

    const result = await http.send({ method: "GET", url: "https://api.paystack.co/transaction" });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.httpStatus).toBe(500);
    expect(result.error.isRetryable).toBe(true);
  });
});
