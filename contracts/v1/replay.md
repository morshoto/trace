# Trace v1 · replay · [#17](https://github.com/morshoto/trace/issues/17)

## Verification plan

Generate eight scenarios per provider. Compare independent runs byte-for-byte and against the manifest. Replay IDs and order, verify gaps, child attribution and invented sensitive markers, and refuse existing output paths.

Run `node --test contracts/v1/replay.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.
