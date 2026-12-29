# Trace v1 · sharing · [#16](https://github.com/morshoto/trace/issues/16)

## Verification plan

Bind approval to a nonempty session selection and exact redacted preview. Reject cross-session references, private fields and paths. Inspect every serialized format with two independent AC5 markers.

Run `node --test contracts/v1/sharing.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.
