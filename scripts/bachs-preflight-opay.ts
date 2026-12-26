export type PreflightLevel = "pass" | "warn" | "fail" | "info";
export type OpayPreflightLevel = Extract<PreflightLevel, "pass" | "fail" | "info">;

/** OPay is informational when optional; only `--require-opay` makes absence blocking. */
export function opayPreflightLevel(enabled: boolean, required: boolean): OpayPreflightLevel {
  if (enabled) return "pass";
  return required ? "fail" : "info";
}

/** Exit 1 on any blocking failure, 2 only for warnings under `--strict`, otherwise 0. */
export function preflightExitCode(
  checks: ReadonlyArray<{ readonly level: PreflightLevel }>,
  strict: boolean,
): 0 | 1 | 2 {
  if (checks.some((check) => check.level === "fail")) return 1;
  if (strict && checks.some((check) => check.level === "warn")) return 2;
  return 0;
}
