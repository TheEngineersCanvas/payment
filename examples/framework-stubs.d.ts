/**
 * Minimal ambient declarations for the frameworks the examples use.
 *
 * The examples are checked in CI (`tsc -p tsconfig.examples.json`) so a type
 * break in the SDK fails the build instead of a reader's editor. The frameworks
 * themselves are deliberately not devDependencies — the SDK has zero runtime
 * dependencies and these stubs are enough to type-check the SDK usage, which is
 * what the example files exist to demonstrate.
 *
 * Types are `any`-based on purpose: this file must never grow into a partial
 * re-implementation of Express, Hono, or Next. `NextResponse` is declared as
 * both a value and a type because the examples annotate return types with it.
 */

declare module "express" {
  const express: any;
  export default express;
}

declare module "hono" {
  export const Hono: any;
}

declare module "next/server" {
  export const NextResponse: any;
  export type NextResponse = any;
}

/**
 * Express and Hono infer handler parameter types from their own generics; with
 * `any` stubs they become implicit. Declaring the callback shape is not worth
 * it, so implicit `any` is relaxed for the examples only — `strictNullChecks`
 * (which makes the `if (!result.ok)` narrowing the examples teach work) stays on.
 */
