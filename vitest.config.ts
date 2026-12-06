import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "tests/**/*.spec.ts"],
    exclude: ["tests/smoke/**"],
    // Integration tests start local HTTP servers; Node 18 CI runners have
    // exceeded the 5 s default while waiting for a request.
    testTimeout: 10_000,
    hookTimeout: 10_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [
        "src/**/*.test.ts",
        "src/public-api/index.ts",
        "src/public-api/version.ts",
        "src/domain/events/**",
        "src/domain/customer/**",
        "src/domain/payment/payment-attempt.ts",
        "src/domain/payment/payment-channel.ts",
        "src/domain/payment/payment-request.ts",
        "src/domain/payment/payment.ts",
        "src/domain/refund/refund.ts",
        "src/domain/webhook/**",
        "src/domain/metadata/**",
        "src/domain/product/product-price.ts",
        "src/domain/subscription/subscription.ts",
        "src/domain/transfer/bank-code.ts",
        "src/domain/transfer/transfer-recipient.ts",
        "src/application/ports/**",
        "src/application/payment-client.ts",
        "src/application/client-config.ts",
        "src/infrastructure/providers/paystack/paystack-types.ts",
        "src/infrastructure/providers/paystack/paystack-transfer-types.ts",
        "src/infrastructure/providers/bachs/bachs-types.ts",
        "src/adapters/nestjs/raw-body-request.ts",
      ],
      thresholds: {
        statements: 80,
        branches: 70,
        functions: 80,
        lines: 80,
      },
    },
  },
});
