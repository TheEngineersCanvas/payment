import type { Metadata } from "../../../domain/metadata/metadata.js";

/**
 * Helpers shared by the Bachs mappers.
 *
 * Bachs asks integrations to parse leniently and to expect day-to-day schema
 * additions, so these helpers never throw on unexpected payload shapes.
 */

/**
 * Bachs timestamps are ISO 8601 UTC and may carry microsecond precision
 * (`2026-02-22T16:20:00.123456+00:00`). `Date` ignores the surplus digits,
 * but an unparseable value must never crash a mapping.
 */
export function toBachsDate(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export function emptyMetadata(): Metadata {
  return Object.freeze({}) as Metadata;
}

/**
 * Bachs metadata is untyped. The domain only carries primitives, so nested
 * values are dropped rather than stringified — silently lossy either way,
 * but this keeps the domain type honest and the payload small.
 */
export function mapBachsMetadata(raw: unknown): Metadata {
  if (!raw || typeof raw !== "object") return emptyMetadata();
  const mapped: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      mapped[key] = value;
    }
  }
  return Object.freeze(mapped);
}
