# Codex replay · [#9](https://github.com/morshoto/trace/issues/9)

> Build a read-only probe

## Verification plan

Start after #8. Use synthetic cases in Git and CI. Keep production changes and private records outside this study.

1. Check that resume preserves order and repeated text.
2. Check that archive copies deduplicate by session and position.
3. Check that gzip and partial tails retain valid events.
4. Check that compaction and missing records mark gaps.
5. Check that tool outputs and injected context never become developer evidence.

Run `node --test research/v0.0.2/codex.test.mjs`. First confirm the missing module fails the suite. Implement the smallest local prototype that satisfies the cases. Refactor on green and rerun `node --test research/v0.0.2/*.test.mjs`.

Classify CLI, desktop and IDE fields by observed version. Measure initial and append costs and peak RSS. Limit conclusions to exercised inputs.
