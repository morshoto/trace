# Trace v1 · golden · [#18](https://github.com/morshoto/trace/issues/18)

## Verification plan

Load each raw case and compare the resulting dashboard and approved renderer input with separate frozen JSON files. Cover all lifecycle states and both providers. Prove AC5 isolation and fail closed on drift without rewriting source data.

Run `node --test contracts/v1/golden.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.
