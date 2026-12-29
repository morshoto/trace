# Trace v1 · evaluation · [#15](https://github.com/morshoto/trace/issues/15)

## Verification plan

Check attribution, corrections and dangling evidence against AC2. Verify cancellation, observed zero, missing weight, reruns and incompatible profiles against AC3–4.

Run `node --test contracts/v1/evaluation.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.
