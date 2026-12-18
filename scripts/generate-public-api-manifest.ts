/**
 * Generates `public-api.json`: a machine-readable description of this
 * package's public surface, for AI agents and tooling.
 *
 * The manifest is built by *introspecting* the real client rather than by
 * hand-writing it, and `tests/contract/public-api-manifest.spec.ts` fails if
 * the committed file drifts from the generated one. Adding a facade method
 * therefore requires regenerating the manifest.
 *
 * Usage:
 *   bun run scripts/generate-public-api-manifest.ts
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { createPaymentClient } from "../src/public-api/client.js";
import { VERSION, ErrorCode, ErrorCategory } from "../src/public-api/index.js";
import { isSubscriptionProvider } from "../src/application/ports/subscription-provider.js";
import type { ProviderCapabilities } from "../src/application/ports/payment-provider.js";
import { normalizeBachsWebhookType } from "../src/infrastructure/providers/bachs/bachs-mapper.js";

export interface PublicApiManifest {
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly types: string;
  readonly invariants: ReadonlyArray<string>;
  readonly client: ReadonlyArray<{
    readonly member: string;
    readonly kind: "service" | "method";
    readonly methods: ReadonlyArray<string>;
  }>;
  readonly providers: ReadonlyArray<{
    readonly id: string;
    readonly subscriptionCapability: boolean;
    readonly capabilities: ProviderCapabilities;
  }>;
  readonly errors: ReadonlyArray<{ readonly name: string; readonly code: string }>;
  readonly errorCategories: ReadonlyArray<string>;
  readonly environmentVariables: ReadonlyArray<string>;
  readonly webhookEvents: {
    readonly normalized: ReadonlyArray<string>;
    readonly bachs: ReadonlyArray<{ readonly providerEvent: string; readonly normalized: string }>;
  };
  readonly docs: ReadonlyArray<{ readonly title: string; readonly path: string; readonly url: string }>;
}

const REPO = "https://github.com/TheEngineersCanvas/payment/blob/master";

const INVARIANTS: ReadonlyArray<string> = [
  "Money is minor units in the SDK; Bachs decimal strings are converted inside the adapter. Never use floating point for money.",
  "Expected failures return Result<T, E>; branch on result.ok. Only programmer errors throw (ValidationError, ConfigurationError).",
  "Webhooks are the fulfilment source of truth, never client redirects.",
  "Webhook verification needs the exact raw body bytes; never re-serialise before verifying.",
  "Payment references and idempotency keys are app-owned; the SDK never generates payment references.",
  "Never log secrets or portal-session URLs; the SDK's logger redacts known secret fields.",
  "Capability calls on an unsupported provider resolve to UnsupportedProviderError (code UNSUPPORTED) instead of throwing.",
];

const ENVIRONMENT_VARIABLES: ReadonlyArray<string> = [
  "TEC_PAYMENT_DEFAULT_PROVIDER",
  "TEC_PAYMENT_LOGGING_LEVEL",
  "TEC_PAYMENT_PAYSTACK_SECRET_KEY",
  "TEC_PAYMENT_PAYSTACK_WEBHOOK_SECRET",
  "TEC_PAYMENT_PAYSTACK_BASE_URL",
  "PAYSTACK_SECRET_KEY",
  "PAYSTACK_WEBHOOK_SECRET",
  "PAYSTACK_BASE_URL",
  "TEC_PAYMENT_BACHS_SECRET_KEY",
  "TEC_PAYMENT_BACHS_WEBHOOK_SECRET",
  "TEC_PAYMENT_BACHS_BASE_URL",
  "TEC_PAYMENT_BACHS_TIMEOUT_MS",
  "BACHS_SECRET_KEY",
  "BACHS_WEBHOOK_SECRET",
  "BACHS_BASE_URL",
];

/** Bachs event names the adapter maps; the drift test asserts each maps to a real event. */
const BACHS_WEBHOOK_EVENTS: ReadonlyArray<string> = [
  "collection.succeeded",
  "collection.failed",
  "collection.underpaid",
  "checkout.completed",
  "checkout.expired",
  "refund.created",
  "refund.paid",
  "refund.failed",
  "payout.created",
  "payout.paid",
  "payout.failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.created",
  "invoice.paid",
  "invoice.payment_failed",
  "customer.created",
  "customer.updated",
  "dispute.created",
  "dispute.updated",
  "dispute.won",
  "dispute.lost",
  "conversion.completed",
  "conversion.failed",
  "payment_method.saved",
];

const NORMALIZED_EVENTS: ReadonlyArray<string> = [
  "payment.initialized",
  "payment.pending",
  "payment.succeeded",
  "payment.failed",
  "payment.underpaid",
  "checkout.completed",
  "checkout.expired",
  "refund.initiated",
  "refund.succeeded",
  "refund.failed",
  "transfer.initiated",
  "transfer.succeeded",
  "transfer.failed",
  "transfer.reversed",
  "subscription.created",
  "subscription.updated",
  "subscription.canceled",
  "invoice.created",
  "invoice.paid",
  "invoice.payment_failed",
  "customer.created",
  "customer.updated",
  "dispute.created",
  "dispute.updated",
  "dispute.won",
  "dispute.lost",
  "conversion.completed",
  "conversion.failed",
  "payment_method.saved",
  "webhook.received",
  "unknown",
];

const DOCS: ReadonlyArray<{ readonly title: string; readonly path: string }> = [
  { title: "Agent cookbook", path: "docs/agents/cookbook.md" },
  { title: "Provider-neutral API reference", path: "docs/public-api.md" },
  { title: "Bachs integration guide", path: "docs/bachs-guide.md" },
  { title: "Architecture", path: "docs/architecture.md" },
  { title: "Migration guide", path: "docs/migration-guide.md" },
  { title: "Provider guide (writing adapters)", path: "docs/provider-guide.md" },
  { title: "Agent index (llms.txt)", path: "llms.txt" },
];

/** Public method names of a service instance, including inherited prototype methods. */
function methodNames(service: object): ReadonlyArray<string> {
  const names = new Set<string>();
  let prototype: object | null = Object.getPrototypeOf(service) as object | null;

  while (prototype && prototype !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(prototype)) {
      if (name === "constructor") continue;
      if (typeof (service as Record<string, unknown>)[name] === "function") names.add(name);
    }
    prototype = Object.getPrototypeOf(prototype) as object | null;
  }

  return [...names].sort();
}

export function buildPublicApiManifest(): PublicApiManifest {
  // No network happens at construction; fake keys only satisfy config validation.
  const client = createPaymentClient({
    providers: {
      paystack: { secretKey: "sk_test_manifest" },
      bachs: { secretKey: "sk_sandbox_manifest", webhookSecret: "whsec_manifest" },
    },
    defaultProvider: "paystack",
  });

  const clientMembers = [
    "payments",
    "refunds",
    "transfers",
    "webhooks",
    "products",
    "subscriptions",
    "customers",
    "events",
    "providers",
    "health",
  ] as const;

  const clientSurface = clientMembers.map((member) => {
    const value = (client as unknown as Record<string, unknown>)[member];
    const isMethod = typeof value === "function";
    return {
      member,
      kind: isMethod ? ("method" as const) : ("service" as const),
      methods: isMethod ? [] : methodNames(value as object),
    };
  });

  const providers = client.providers.list().map((id) => {
    const instance = client.providers.get(id);
    return {
      id,
      subscriptionCapability: isSubscriptionProvider(instance),
      capabilities: client.providers.capabilities(id),
    };
  });

  return {
    name: "@theengineerscanvas/payment",
    version: VERSION,
    description:
      "Provider-agnostic payment SDK: payments, refunds, payouts, products, subscriptions, billing customers, verified webhooks. Paystack and Bachs adapters included.",
    types: "./dist/index.d.ts",
    invariants: INVARIANTS,
    client: clientSurface,
    providers,
    errors: Object.entries(ErrorCode).map(([name, code]) => ({ name, code })),
    errorCategories: Object.values(ErrorCategory),
    environmentVariables: ENVIRONMENT_VARIABLES,
    webhookEvents: {
      normalized: NORMALIZED_EVENTS,
      bachs: BACHS_WEBHOOK_EVENTS.map((providerEvent) => ({
        providerEvent,
        normalized: normalizeBachsWebhookType(providerEvent),
      })),
    },
    docs: DOCS.map((doc) => ({ ...doc, url: `${REPO}/${doc.path}` })),
  };
}

const isDirectRun = process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  const here = dirname(fileURLToPath(import.meta.url));
  const target = join(here, "..", "public-api.json");
  const manifest = buildPublicApiManifest();
  writeFileSync(target, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(`Wrote ${target} (version ${manifest.version})`);
}
