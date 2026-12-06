# Task: Fix CI on a clean checkout after the RC16 release

**Date:** 2026-12-06

## Objective

The first CI run after the public-npm release exposed two clean-checkout
failures. Neither was caused by the release code, but both made the default
branch red.

## Summary

1. **`package` job — Publint failed.** The job ran `publint` without building, so
   every `exports` target in `dist/` was reported missing. `attw` and `publint`
   now run after `bun run build`.
2. **Node 18 runtime job — webhook integration tests timed out.** Two
   `tests/integration/webhook-flow.spec.ts` cases exceeded Vitest's 5 s default
   while waiting for the local HTTP server on a slow runner. The global test and
   hook timeouts are now 10 s; the tests still fail fast on real hangs.

## Files Changed

| File | Change |
|------|--------|
| `.github/workflows/ci.yml` | Build the package before `attw` and `publint` |
| `vitest.config.ts` | `testTimeout` and `hookTimeout` set to 10 s |
| `docs/memory/current-state.md` | CI status note |
| `docs/progress/task-024-ci-clean-checkout.md` | This log |

## Design Decisions

- **Build, don't skip the audit.** The packaged-artifact checks are valuable;
  the missing piece was a build step on a clean checkout.
- **10 s, not "no timeout".** Integration tests start real servers and can be
  slow on shared CI, but a hang should still fail the run.

## Security Review

No runtime or API changes. No secrets. The CI workflow remains read-only.

## Testing Guide

```bash
bun run test                 # 384 pass, 38 skipped
bun run build
bunx publint                 # clean apart from the intentional sideEffects suggestion
bunx @arethetypeswrong/cli --pack .
```

Simulate the clean-checkout package job with `dist/` absent:

```bash
mv dist /tmp/opencode/dist-backup
bun run build
bunx publint
mv /tmp/opencode/dist-backup dist
```

Expected: `publint` resolves every `exports` target and only reports the
`sideEffects` suggestion.

## Risks

- The Node 18 timeout may have been a transient runner issue; the 10 s ceiling
  gives the server tests room without hiding a real deadlock.

## Future Improvements

- Add `workflow_dispatch` to the release workflow for manual re-runs.
- Consider a separate integration-test project with its own timeout instead of a
  global 10 s.

## Related Tasks

- `task-023-public-npm-release.md` — the release whose CI run exposed these.

## Suggested Git Commit

```
ci: build before package audits and give integration tests more time
```
