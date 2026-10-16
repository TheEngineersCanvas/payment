import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { buildPublicApiManifest, type PublicApiManifest } from "../../scripts/generate-public-api-manifest.js";
import { VERSION } from "../../src/public-api/index.js";
import { normalizeBachsWebhookType } from "../../src/infrastructure/providers/bachs/bachs-mapper.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function committedManifest(): PublicApiManifest {
  const raw = readFileSync(join(__dirname, "..", "..", "public-api.json"), "utf-8");
  return JSON.parse(raw) as PublicApiManifest;
}

describe("public-api.json manifest", () => {
  it("matches the generated manifest (run `bun run scripts/generate-public-api-manifest.ts`)", () => {
    expect(buildPublicApiManifest()).toEqual(committedManifest());
  });

  it("reports the running version", () => {
    expect(committedManifest().version).toBe(VERSION);
  });

  it("documents every client member", () => {
    const manifest = committedManifest();
    const members = manifest.client.map((entry) => entry.member);
    expect(members).toEqual([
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
    ]);

    for (const entry of manifest.client) {
      if (entry.kind === "service") {
        expect(entry.methods.length, `${entry.member} exposes methods`).toBeGreaterThan(0);
      }
    }
  });

  it("documents real facade methods", () => {
    const methods = (member: string): ReadonlyArray<string> =>
      committedManifest().client.find((entry) => entry.member === member)?.methods ?? [];

    expect(methods("payments")).toEqual(["fetch", "initialize", "list", "verify"]);
    expect(methods("refunds")).toEqual(["create", "fetch"]);
    expect(methods("transfers")).toContain("initiate");
    expect(methods("webhooks")).toEqual(["receive"]);
    expect(methods("products")).toContain("create");
    expect(methods("subscriptions")).toContain("cancel");
    expect(methods("customers")).toContain("createPortalSession");
  });

  it("documents both providers with their subscription capability", () => {
    const manifest = committedManifest();
    const ids = manifest.providers.map((provider) => provider.id).sort();
    expect(ids).toEqual(["bachs", "paystack"]);

    const bachs = manifest.providers.find((provider) => provider.id === "bachs");
    const paystack = manifest.providers.find((provider) => provider.id === "paystack");
    expect(bachs?.subscriptionCapability).toBe(true);
    expect(paystack?.subscriptionCapability).toBe(false);
    expect(bachs?.capabilities.supportedCurrencies).toContain("NGN");
    expect(paystack?.capabilities.supportsTransfers).toBe(true);
  });

  it("lists the error codes the SDK can return", () => {
    const manifest = committedManifest();
    const codes = manifest.errors.map((error) => error.code);
    expect(codes).toContain("UNSUPPORTED");
    expect(codes).toContain("PROVIDER_RATE_LIMIT");
    expect(manifest.errorCategories).toContain("unsupported");
  });

  it("maps every documented Bachs webhook event to a known normalised type", () => {
    const manifest = committedManifest();
    expect(manifest.webhookEvents.bachs.length).toBeGreaterThanOrEqual(20);

    for (const entry of manifest.webhookEvents.bachs) {
      expect(normalizeBachsWebhookType(entry.providerEvent), entry.providerEvent).toBe(entry.normalized);
      expect(entry.normalized, entry.providerEvent).not.toBe("unknown");
    }
  });

  it("points at documentation that exists in the repository", () => {
    const manifest = committedManifest();
    expect(manifest.docs.length).toBeGreaterThan(0);
    for (const doc of manifest.docs) {
      expect(readFileSync(join(__dirname, "..", "..", doc.path), "utf-8").length).toBeGreaterThan(0);
    }
  });
});
