# Evaluate bridge · [#12](https://github.com/morshoto/trace/issues/12)

> Replay AC3 with a sentinel session

## Verification plan

Start after #11. Use synthetic cases in Git and CI. Keep production changes and private records outside this study.

1. Check that only A gains a result while B stays untouched.
2. Check that cancelled work cannot commit late.
3. Check that errors retain previous success.
4. Check that cache keys separate prompts and revisions.
5. Check that weight changes reuse scores.

Run `node --test research/v0.0.2/bridge.test.mjs`. First confirm the missing module fails the suite. Implement the smallest local prototype that satisfies the cases. Refactor on green and rerun `node --test research/v0.0.2/*.test.mjs`.

Measure click through redraw for cold, warm prompt, cache, weight and full paths. Report sample size, median, p95 and fallback UX. Limit conclusions to exercised inputs.
