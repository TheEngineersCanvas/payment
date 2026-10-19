/**
 * Thin sandbox client used by the live validation scripts and the integration
 * suite.
 *
 * It deliberately bypasses the SDK so a validation run can compare "what Bachs
 * actually returned" with "what the SDK mapped it to". A mismatch is the finding;
 * using the SDK for both sides would hide it.
 *
 * Usage:
 *   BACHS_SECRET_KEY=sk_sandbox_... bun run scripts/bachs-sandbox.ts health
 */

export const BACHS_SANDBOX_URL = "https://sandbox-api.bachs.io";

export interface SandboxResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly body: unknown;
}

export interface SandboxOptions {
  readonly baseUrl?: string;
  readonly secretKey?: string;
}

function resolveOptions(options: SandboxOptions = {}): {
  baseUrl: string;
  secretKey: string;
} {
  const secretKey = options.secretKey ?? process.env["BACHS_SECRET_KEY"];
  if (!secretKey) {
    throw new Error(
      "BACHS_SECRET_KEY is not set. Export a sandbox key (sk_sandbox_...) before running live validation.",
    );
  }
  // A sandbox key only works against the sandbox host, and a live key must never
  // be pointed at it by accident.
  const baseUrl = options.baseUrl
    ?? (secretKey.startsWith("sk_sandbox_") ? BACHS_SANDBOX_URL : "https://api.bachs.io");
  return { baseUrl, secretKey };
}

export class BachsSandbox {
  private readonly baseUrl: string;
  private readonly secretKey: string;

  constructor(options: SandboxOptions = {}) {
    const resolved = resolveOptions(options);
    this.baseUrl = resolved.baseUrl;
    this.secretKey = resolved.secretKey;
  }

  get host(): string {
    return this.baseUrl;
  }

  async request(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<SandboxResponse> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Keep the raw text; some error paths are not JSON.
    }

    return { status: response.status, ok: response.ok, body: parsed };
  }

  /** Unwraps `{ items, pagination }`-style list envelopes. */
  async list(path: string): Promise<unknown> {
    const result = await this.request("GET", path);
    if (!result.ok) {
      throw new Error(`${path} failed with ${result.status}: ${JSON.stringify(result.body)}`);
    }
    return result.body;
  }
}
