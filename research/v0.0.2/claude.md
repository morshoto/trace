# Claude Code replay · [#10](https://github.com/morshoto/trace/issues/10)

> Probe local transcripts read-only

## Verification plan

Start after #8. Use synthetic cases in Git and CI. Keep production changes and private records outside this study.

1. Check that fork siblings keep distinct parents.
2. Check that resumes deduplicate UUIDs across files.
3. Check that missing ancestors and damaged lines surface gaps.
4. Check that mixed user blocks split tool results.
5. Check that child sessions retain agent identity.

Run `node --test research/v0.0.2/claude.test.mjs`. First confirm the missing module fails the suite. Implement the smallest local prototype that satisfies the cases. Refactor on green and rerun `node --test research/v0.0.2/*.test.mjs`.

Classify fields by version. Measure initial and append costs and peak RSS. Limit conclusions to exercised inputs.
