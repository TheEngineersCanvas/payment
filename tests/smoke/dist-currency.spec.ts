import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const cjsPath = resolve(repoRoot, "dist/index.cjs");
const esmPath = resolve(repoRoot, "dist/index.js");

function runNode(args: readonly string[]): string {
  return execFileSync(process.execPath, [...args], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
}

function assertBuildExists() {
  if (!existsSync(cjsPath) || !existsSync(esmPath)) {
    throw new Error("Run `bun run build` before the dist smoke tests");
  }
}

describe("dist artifacts export runtime values", () => {
  it("CJS build (require) exposes Currency and branded value factories", () => {
    assertBuildExists();

    const out = runNode([
      "-e",
      [
        `const sdk = require(${JSON.stringify(cjsPath)});`,
        `const names = ["Currency", "Money", "MinorUnits", "PaymentReference"];`,
        `for (const n of names) { if (typeof sdk[n] !== "function") { console.error("missing export: " + n); process.exit(1); } }`,
        `if (sdk.Currency("NGN") !== "NGN") { console.error("Currency failed"); process.exit(1); }`,
        `if (sdk.Currency.NGN !== "NGN" || sdk.Currency.GBP !== "GBP") { console.error("Currency constants failed"); process.exit(1); }`,
        `console.log("cjs-ok");`,
      ].join(""),
    ]);

    expect(out).toBe("cjs-ok");
  });

  it("ESM build (import) exposes Currency and branded value factories", () => {
    assertBuildExists();

    const out = runNode([
      "--input-type=module",
      "-e",
      [
        `import * as sdk from ${JSON.stringify(esmPath)};`,
        `const names = ["Currency", "Money", "MinorUnits", "PaymentReference"];`,
        `for (const n of names) { if (typeof sdk[n] !== "function") { console.error("missing export: " + n); process.exit(1); } }`,
        `if (sdk.Currency("NGN") !== "NGN") { console.error("Currency failed"); process.exit(1); }`,
        `if (sdk.Currency.NGN !== "NGN" || sdk.Currency.GBP !== "GBP") { console.error("Currency constants failed"); process.exit(1); }`,
        `console.log("esm-ok");`,
      ].join(""),
    ]);

    expect(out).toBe("esm-ok");
  });
});