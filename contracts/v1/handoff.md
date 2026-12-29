# Trace v1 · handoff · [#20](https://github.com/morshoto/trace/issues/20)

## Verification plan

Run independent SDK and dashboard readers against the same normal fixture for both providers. Verify matching IDs, scores and approved topics, rejection of tampered inputs, working TRD links and explicit F1–F7 and AC1–6 readiness gates.

Run `node --test contracts/v1/handoff.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.
