# Trace v1 · validation · [#19](https://github.com/morshoto/trace/issues/19)

## Verification plan

Run pnpm contracts from a fresh checkout and CI. Reject malformed raw fixtures, invalid references, unexpected share fields, golden drift and incompatible v1 schema edits. Ensure a failed build preserves source bytes.

Run `node --test contracts/v1/validation.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.
