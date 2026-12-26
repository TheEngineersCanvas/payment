import { describe, expect, it } from "vitest";
import {
  opayPreflightLevel,
  preflightExitCode,
  type PreflightLevel,
} from "../../scripts/bachs-preflight-opay.js";

describe("Bachs preflight OPay reporting", () => {
  it("keeps a disabled OPay method informational unless explicitly required", () => {
    expect(opayPreflightLevel(false, false)).toBe("info");
    expect(opayPreflightLevel(false, true)).toBe("fail");
  });

  it("passes when OPay is enabled whether or not it is required", () => {
    expect(opayPreflightLevel(true, false)).toBe("pass");
    expect(opayPreflightLevel(true, true)).toBe("pass");
  });

  it("does not fail --strict checks for optional OPay information", () => {
    const checks = [{ level: "pass" as const }, { level: "info" as const }];
    expect(preflightExitCode(checks, false)).toBe(0);
    expect(preflightExitCode(checks, true)).toBe(0);
  });

  it("turns warnings into exit 2 only under --strict and failures always into exit 1", () => {
    const warning: ReadonlyArray<{ level: PreflightLevel }> = [{ level: "warn" }];
    expect(preflightExitCode(warning, false)).toBe(0);
    expect(preflightExitCode(warning, true)).toBe(2);

    const requiredOpayDisabled: ReadonlyArray<{ level: PreflightLevel }> = [
      { level: "fail" },
      { level: "warn" },
    ];
    expect(preflightExitCode(requiredOpayDisabled, false)).toBe(1);
    expect(preflightExitCode(requiredOpayDisabled, true)).toBe(1);
  });
});
