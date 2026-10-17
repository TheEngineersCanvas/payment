/**
 * Retry timing for `FetchHttpClient`.
 *
 * Kept pure and separate so the policy is unit-testable without waiting on
 * real timers: providers rate-limit with `Retry-After`, and ignoring it (or
 * sleeping for an unbounded time) are both wrong.
 */

export const DEFAULT_RETRY_DELAY_MS = 500;
export const RETRY_JITTER_MS = 250;

/** Ceiling for an honoured `Retry-After`; never sleep longer than this. */
export const MAX_RETRY_AFTER_MS = 10_000;

/**
 * Parses a `Retry-After` header (delta-seconds or HTTP-date) into milliseconds.
 * Returns `undefined` when the header is absent or unparseable.
 */
export function parseRetryAfterMs(
  header: string | undefined,
  nowMs: number,
): number | undefined {
  if (header === undefined) return undefined;
  const trimmed = header.trim();
  if (trimmed.length === 0) return undefined;

  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }

  const date = new Date(trimmed);
  // An HTTP-date always contains letters (e.g. "GMT"); anything else that
  // merely happens to parse as a date (like "-5") is not a Retry-After value.
  if (Number.isNaN(date.getTime()) || !/[A-Za-z]/.test(trimmed)) return undefined;
  return Math.max(0, date.getTime() - nowMs);
}

export interface RetryDelayInput {
  /** Value from `Retry-After`, when the provider sent one. Honoured exactly. */
  readonly retryAfterMs?: number;
  readonly baseDelayMs?: number;
  readonly jitterMs?: number;
  readonly maxDelayMs?: number;
  readonly random?: () => number;
}

/**
 * Delay before the next attempt.
 *
 * A provider-supplied `Retry-After` wins (capped at `maxDelayMs`); otherwise a
 * jittered base delay is used so a fleet of clients does not retry in lockstep.
 */
export function computeRetryDelayMs(input: RetryDelayInput = {}): number {
  const base = input.baseDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const jitter = input.jitterMs ?? RETRY_JITTER_MS;
  const max = input.maxDelayMs ?? MAX_RETRY_AFTER_MS;
  const random = input.random ?? Math.random;

  const candidate = input.retryAfterMs !== undefined
    ? input.retryAfterMs
    : base + Math.floor(random() * jitter);

  return Math.min(Math.max(candidate, 0), max);
}
