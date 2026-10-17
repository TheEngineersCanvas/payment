import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(__dirname, "..", "..", "src");

type Layer = "domain" | "application" | "infrastructure" | "public-api" | "adapters" | "shared" | "errors";

/**
 * The documented layer matrix (docs/architecture.md). `domain` knows nothing
 * outside itself; `application` orchestrates domain; `infrastructure`
 * implements application ports; `public-api` is the firewall; `adapters` may
 * only talk to the public API.
 */
const ALLOWED: Readonly<Record<Layer, ReadonlyArray<Layer>>> = {
  domain: ["domain", "shared", "errors"],
  application: ["application", "domain", "shared", "errors"],
  infrastructure: ["infrastructure", "application", "domain", "shared", "errors"],
  "public-api": ["public-api", "application", "domain", "shared", "errors", "infrastructure", "adapters"],
  adapters: ["adapters", "public-api", "shared", "errors"],
  shared: ["shared", "errors"],
  errors: ["errors", "domain", "shared"],
};

function listSourceFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listSourceFiles(full));
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      files.push(full);
    }
  }
  return files;
}

function layerOf(file: string): Layer | undefined {
  const relative = file.slice(SRC.length + 1).split("/")[0] ?? "";
  const layers: ReadonlyArray<Layer> = ["domain", "application", "infrastructure", "public-api", "adapters", "shared", "errors"];
  return layers.find((layer) => layer === relative);
}

function importSpecifiers(source: string): string[] {
  const specifiers = new Set<string>();
  const patterns = [
    /\bfrom\s+"([^"]+)"/g,
    /\bimport\s+"([^"]+)"/g,
    /\bimport\s*\(\s*"([^"]+)"\s*\)/g,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source)) !== null) {
      specifiers.add(match[1]!);
    }
  }
  return [...specifiers];
}

function resolveTarget(importer: string, specifier: string): string | undefined {
  if (!specifier.startsWith(".")) return undefined;
  const base = resolve(dirname(importer), specifier.replace(/\.js$/, ""));
  const candidates = [`${base}.ts`, join(base, "index.ts"), base];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

describe("layer boundaries", () => {
  const files = listSourceFiles(SRC);

  it("finds source files to check", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("respects the documented dependency matrix", () => {
    const violations: string[] = [];

    for (const file of files) {
      const fromLayer = layerOf(file);
      if (!fromLayer) continue;

      const source = readFileSync(file, "utf-8");
      for (const specifier of importSpecifiers(source)) {
        const target = resolveTarget(file, specifier);
        if (!target || !target.startsWith(SRC)) continue;

        const toLayer = layerOf(target);
        if (!toLayer) continue;
        if (ALLOWED[fromLayer].includes(toLayer)) continue;

        violations.push(
          `${file.slice(SRC.length + 1)} (${fromLayer}) imports ${target.slice(SRC.length + 1)} (${toLayer})`,
        );
      }
    }

    expect(violations, `Layer violations:\n${violations.join("\n")}`).toEqual([]);
  });

  it("keeps the NestJS peer dependency out of the core layers", () => {
    const offenders: string[] = [];

    for (const file of files) {
      if (file.includes(`${join("src", "adapters")}`)) continue;
      const source = readFileSync(file, "utf-8");
      if (/from\s+"@nestjs\//.test(source)) {
        offenders.push(file.slice(SRC.length + 1));
      }
    }

    expect(offenders, `NestJS imports outside src/adapters:\n${offenders.join("\n")}`).toEqual([]);
  });

  it("keeps production code independent of the test suite", () => {
    const offenders: string[] = [];

    for (const file of files) {
      const source = readFileSync(file, "utf-8");
      if (/from\s+"[^"]*tests\//.test(source) || /from\s+"\.\.\/\.\.\/tests\//.test(source)) {
        offenders.push(file.slice(SRC.length + 1));
      }
    }

    expect(offenders, `src files importing tests:\n${offenders.join("\n")}`).toEqual([]);
  });
});
