# Evidence and scoring · [#11](https://github.com/morshoto/trace/issues/11)

> Hand-annotate adoption, revision, deferral and AI-only cases

## Verification plan

Start after #8. Use synthetic cases in Git and CI. Keep production changes and private records outside this study.

1. Check that decision labels retain expected IDs.
2. Check that AI-only verification earns no credit.
3. Check that uncertain actors stay excluded.
4. Check that two prompt profiles produce traceable scores.
5. Check that corrections leave inputs intact.
6. Check that missing differs from zero.

Run `node --test research/v0.0.2/scoring.test.mjs`. First confirm the missing module fails the suite. Implement the smallest local prototype that satisfies the cases. Refactor on green and rerun `node --test research/v0.0.2/*.test.mjs`.

Compare false and missing links under AC2. Document versions, payload, destination, token accounting and offline limits. Limit conclusions to exercised inputs.
