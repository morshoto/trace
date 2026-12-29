# Trace v1 · session · [#14](https://github.com/morshoto/trace/issues/14)

## Verification plan

Check both providers and a resumed conversation. Reject duplicate identities, invalid order, unsupported versions, foreign parents and incorrect tool attribution. Preserve gaps and unknown usage.

Run `node --test contracts/v1/session.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.
