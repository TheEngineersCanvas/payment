import type { PaymentClient } from "../application/payment-client.js";
import type { PaymentClientConfig } from "../application/client-config.js";
import { MockHttpClient } from "../infrastructure/http/mock-http-client.js";
import { createPaymentClient } from "./client.js";
import type { Provider } from "../domain/provider/provider.js";

export { MockHttpClient } from "../infrastructure/http/mock-http-client.js";
export type { MockResponse } from "../infrastructure/http/mock-http-client.js";

export interface MockClientOptions {
  readonly provider?: string;
  readonly webhookSecret?: string;
}

const MOCK_BASE_URLS: Readonly<Record<string, string>> = {
  paystack: "https://api.paystack.co",
  bachs: "https://sandbox-api.bachs.io",
};

export function createMockClient(options?: MockClientOptions): {
  client: PaymentClient;
  http: MockHttpClient;
} {
  const http = new MockHttpClient();
  const webhookSecret = options?.webhookSecret ?? "whsec_mock";
  const providerId = (options?.provider ?? "paystack") as Provider;

  const config: PaymentClientConfig = {
    providers: {
      [providerId]: {
        secretKey: "sk_mock",
        webhookSecret,
        // The mock intercepts every request, but the recorded URLs (and any
        // assertion on them) have to name the provider actually under test.
        baseUrl: MOCK_BASE_URLS[providerId] ?? MOCK_BASE_URLS["paystack"]!,
        timeoutMs: 5_000,
      },
    },
    defaultProvider: providerId,
    httpClient: http,
  };

  const client = createPaymentClient(config);

  return { client, http };
}
