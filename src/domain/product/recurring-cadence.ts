import { ValidationError } from "../../errors/validation-error.js";

export type RecurringInterval = "day" | "week" | "month" | "year";

/**
 * How often a recurring product bills. Bachs expresses cadences the same way
 * on products (`billing_cycle`) and in checkout sessions (`recurring`).
 */
export interface RecurringCadence {
  readonly interval: RecurringInterval;
  readonly frequency: number;
}

const INTERVALS: ReadonlySet<string> = new Set(["day", "week", "month", "year"]);

/**
 * Validates and brands a billing cadence.
 *
 * @throws {ValidationError} when the interval is unknown or the frequency is
 * not a positive integer
 */
export function RecurringCadence(input: { interval: string; frequency: number }): RecurringCadence {
  if (!INTERVALS.has(input.interval)) {
    throw new ValidationError(
      `Invalid billing interval "${input.interval}": must be day, week, month, or year`,
    );
  }
  if (!Number.isInteger(input.frequency) || input.frequency < 1) {
    throw new ValidationError(
      `Invalid billing frequency "${input.frequency}": must be a positive integer`,
    );
  }
  return { interval: input.interval as RecurringInterval, frequency: input.frequency };
}
