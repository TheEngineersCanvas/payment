import type { ListQuery } from "../../../application/ports/payment-provider.js";

export const DEFAULT_PAGE_SIZE = 50;
/** Bachs caps `limit` at 100 on every list endpoint. */
export const MAX_PAGE_SIZE = 100;

export interface BachsPagination {
  readonly limit: number;
  readonly offset: number;
  /** `true` when the requested page size exceeded the provider maximum. */
  readonly clamped: boolean;
}

/**
 * `limit`/`offset` pagination for Bachs.
 *
 * The provider caps `limit` at 100 but computes the offset from the value the
 * caller sent, so an unclamped page size silently skips records between
 * pages. Clamping first keeps paging consistent with what the response
 * reports.
 */
export function resolveBachsPagination(query: ListQuery): BachsPagination {
  const requested = query.perPage ?? DEFAULT_PAGE_SIZE;
  const limit = Math.min(
    Math.max(Number.isFinite(requested) ? Math.trunc(requested) : DEFAULT_PAGE_SIZE, 1),
    MAX_PAGE_SIZE,
  );
  const offset = query.cursor ? 0 : Math.max((query.page ?? 1) - 1, 0) * limit;
  return { limit, offset, clamped: limit !== requested };
}
