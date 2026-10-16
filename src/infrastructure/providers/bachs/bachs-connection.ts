import type { ProviderConfig } from "../../../application/ports/provider-factory.js";

const BACHS_LIVE_BASE_URL = "https://api.bachs.io";
const BACHS_SANDBOX_BASE_URL = "https://sandbox-api.bachs.io";
const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Connection settings shared by every Bachs client in this adapter.
 *
 * `sk_sandbox_` keys only work against the sandbox host and `sk_live_` keys
 * only against production, so the host is derived from the key unless an
 * explicit base URL is configured.
 */
export interface BachsConnection {
  readonly baseUrl: string;
  readonly secretKey: string;
  readonly webhookSecret: string;
  readonly webhookToleranceSeconds: number | undefined;
  readonly timeoutMs: number;
  /** `sandbox` or `live`, for logging only. */
  readonly environment: "sandbox" | "live";
}

export function createBachsConnection(config: ProviderConfig): BachsConnection {
  const baseUrl = config.baseUrl ?? (
    config.secretKey.startsWith("sk_sandbox_") ? BACHS_SANDBOX_BASE_URL : BACHS_LIVE_BASE_URL
  );

  return {
    baseUrl,
    secretKey: config.secretKey,
    webhookSecret: config.webhookSecret ?? "",
    webhookToleranceSeconds: readTolerance(config.options),
    timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    environment: baseUrl === BACHS_SANDBOX_BASE_URL ? "sandbox" : "live",
  };
}

function readTolerance(options: ProviderConfig["options"]): number | undefined {
  const value = options?.["webhookToleranceSeconds"];
  return typeof value === "number" ? value : undefined;
}
