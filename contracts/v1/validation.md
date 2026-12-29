# Trace v1 · validation · [#19](https://github.com/morshoto/trace/issues/19)

## Verification plan

Run pnpm contracts from a fresh checkout and CI. Reject malformed raw fixtures, invalid references, unexpected share fields, golden drift and incompatible v1 schema edits. Ensure a failed build preserves source bytes.

Run `node --test contracts/v1/validation.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.

## Shared validation and migration

From a clean clone run `pnpm install --frozen-lockfile` and `pnpm contracts`. The dedicated CI job and build run the same gate. Job logs include the checkout commit, OS and toolchain. Validation reads only the repository's synthetic inputs. It checks both consumers, raw bytes, schemas, ordered replay, fixture inventory and complete projections. It never rewrites sources. Negative probes use disposable copies.

The [baseline](./baseline.json) records SHA-256 for the five executable schema and fixture modules plus every v1 raw input, manifest and expected output. It intentionally flags even formatting drift. This is a review aid, not proof of approval. Do not regenerate it to silence failures.

For changes, start with a failing consumer case and classify compatibility. Keep v1 stable for breaking changes. Add a versioned sibling directory with migration examples, exercise both readers and run both versions in CI. Generate candidate fixtures in a fresh directory, compare bytes and semantics, review both private and public outputs, and attach the diff and validation results. For an agreed compatible correction, update only reviewed digests using `shasum -a 256 PATH`. Require Team A and Team B approval on the resulting head. Retire old readers only after coordinated migration.
