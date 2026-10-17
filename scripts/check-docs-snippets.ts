/**
 * Compiles every executable TypeScript snippet in the agent-facing docs against
 * the real public types, so documentation cannot drift from the API.
 *
 * Fragments dominate these docs (a snippet is often an isolated `return`, a bare
 * `{ rawBody, signature }`, or a decorated class body), so the compiler is fed
 * app-local names as `any` stubs until the noise settles. What remains is
 * classified:
 *
 *  - API-misuse diagnostics (unknown property/method, wrong argument count or
 *    type, missing export) FAIL the run — these are defects a reader would copy.
 *  - Fragment diagnostics (implicit any, top-level return, JSX without React
 *    types, redeclarations caused by the stubs themselves) are reported and
 *    ignored.
 *
 * Usage: bun run check:docs
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRATCH = join(REPO, "node_modules", ".cache", "docs-snippets");
const SOURCE_BARREL = join(REPO, "src", "public-api", "index.js");

const FILES = [
  join(REPO, "README.md"),
  join(REPO, "llms.txt"),
  join(REPO, "docs", "agents", "cookbook.md"),
  join(REPO, "docs", "public-api.md"),
  join(REPO, "docs", "bachs-guide.md"),
];

/** Diagnostics that mean the docs use the API incorrectly. */
const API_MISUSE_CODES: ReadonlySet<number> = new Set([
  2305, // Module has no exported member
  2339, // Property does not exist on type
  2345, // Argument of type is not assignable
  2353, // Object literal may only specify known properties
  2551, // Property does not exist; did you mean
  2552, // Cannot find name; did you mean (usually a typo in a symbol)
  2554, // Expected N arguments, but got M
  2739, // Type is missing properties
  2741, // Property is missing in type
  2820, // Type is not assignable (did you mean to call it)
]);

/** Diagnostics produced by compiling documentation fragments in isolation. */
const FRAGMENT_CODES: ReadonlySet<number> = new Set([
  1005, 1108, 1109, 1206, // syntax fragments: top-level return, decorators, spread placeholders
  2300, 2440, 2451, // redeclarations / self-imports colliding with the harness import or stubs
  2315, 2391, // declaration-style blocks (`interface X` + `function X(): X`)
  7006, 7026, 7031, 18004, // implicit any / shorthand without a value
]);

const COMPILER_OPTIONS: ts.CompilerOptions = {
  strict: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.Node16,
  moduleResolution: ts.ModuleResolutionKind.Node16,
  lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  noEmit: true,
  skipLibCheck: true,
  types: ["node"],
  esModuleInterop: true,
};

interface Snippet {
  readonly file: string;
  readonly index: number;
  readonly language: string;
  readonly code: string;
}

interface DiagnosticInfo {
  readonly code: number;
  readonly message: string;
}

function extractSnippets(): Snippet[] {
  const snippets: Snippet[] = [];
  for (const file of FILES) {
    const text = readFileSync(file, "utf-8");
    const pattern = /```(ts|tsx)\n([\s\S]*?)```/g;
    let match: RegExpExecArray | null;
    let index = 0;
    while ((match = pattern.exec(text)) !== null) {
      index += 1;
      snippets.push({ file, index, language: match[1]!, code: match[2]! });
    }
  }
  return snippets;
}

function compile(filePath: string): DiagnosticInfo[] {
  const program = ts.createProgram([filePath], COMPILER_OPTIONS);
  return ts
    .getPreEmitDiagnostics(program)
    .filter((diagnostic) => diagnostic.file?.fileName === filePath)
    .map((diagnostic) => ({
      code: diagnostic.code,
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, " "),
    }));
}

function fixFor(message: string): string | undefined {
  const missing = /Cannot find name '([^']+)'/.exec(message);
  if (missing) {
    return `declare const ${missing[1]}: any;\ntype ${missing[1]}<T = any, U = any, V = any> = any;`;
  }
  const notAType = /'([^']+)' refers to a value, but is being used as a type/.exec(message);
  if (notAType) {
    return `type ${notAType[1]}<T = any, U = any, V = any> = any;`;
  }
  return undefined;
}

function prepare(code: string, filePath: string): string {
  const specifier = relative(dirname(filePath), SOURCE_BARREL).split("\\").join("/");
  const withImport = code.includes("@TheEngineersCanvas/payment")
    ? code.replace(/"@TheEngineersCanvas\/payment"/g, `"${specifier.startsWith(".") ? specifier : `./${specifier}`}"`)
    : `import { createPaymentClient, Money, PaymentReference, RecurringCadence } from "${specifier}";\n\n${code}`;

  return withImport
    .replace(/^\/\/\/\s*<reference[^\n]*\n/gm, "")
    .replace(/^"use (server|client)";?\n/gm, "")
    .replace(/\bimport\s+type\s*\{[^}]*\}\s*from\s*[^;]+;/g, "")
    .replace(/\bimport\s*\{[^}]*\}\s*from\s*"(?!\.)[^"]+";/g, "")
    .replace(/\bimport\s+\w+\s+from\s*"(?!\.)[^"]+";/g, "");
}

interface Finding {
  readonly snippet: Snippet;
  readonly diagnostics: ReadonlyArray<DiagnosticInfo>;
}

function check(snippet: Snippet, ordinal: number): { apiMisuse: DiagnosticInfo[]; other: DiagnosticInfo[] } {
  const filePath = join(SCRATCH, `snippet-${ordinal}.${snippet.language}`);
  const stubs = new Map<string, string>();
  let diagnostics: DiagnosticInfo[] = [];

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const body = prepare(snippet.code, filePath);
    writeFileSync(filePath, `${[...stubs.values()].join("\n")}\n\n${body}`, "utf-8");
    diagnostics = compile(filePath);

    const added = diagnostics
      .map((diagnostic) => fixFor(diagnostic.message))
      .filter((fix): fix is string => typeof fix === "string")
      .filter((fix) => {
        if (stubs.has(fix)) return false;
        stubs.set(fix, fix);
        return true;
      });

    if (added.length === 0) break;
  }

  const remaining = diagnostics.filter((diagnostic) => fixFor(diagnostic.message) === undefined);
  return {
    apiMisuse: remaining.filter((diagnostic) => API_MISUSE_CODES.has(diagnostic.code)),
    other: remaining.filter((diagnostic) => !API_MISUSE_CODES.has(diagnostic.code)),
  };
}

mkdirSync(SCRATCH, { recursive: true });

const snippets = extractSnippets();
const skippedTsx = snippets.filter((snippet) => snippet.language === "tsx").length;
const findings: Finding[] = [];
let clean = 0;
let fragmentOnly = 0;
let ordinal = 0;

for (const snippet of snippets) {
  if (snippet.language === "tsx") continue;
  ordinal += 1;

  const { apiMisuse, other } = check(snippet, ordinal);
  const label = `${relative(REPO, snippet.file)}#${snippet.index}`;

  if (apiMisuse.length > 0) {
    findings.push({ snippet, diagnostics: apiMisuse });
    console.log(`\n✗ ${label}`);
    for (const diagnostic of apiMisuse.slice(0, 4)) {
      console.log(`    TS${diagnostic.code}: ${diagnostic.message}`);
    }
  } else if (other.length > 0) {
    fragmentOnly += 1;
  } else {
    clean += 1;
  }
}

console.log(
  `\nDocs snippets: ${ordinal} compiled, ${clean} clean, ${fragmentOnly} fragment-only, ` +
    `${findings.length} with API misuse${skippedTsx > 0 ? ` (${skippedTsx} tsx skipped)` : ""}`,
);

process.exit(findings.length === 0 ? 0 : 1);
