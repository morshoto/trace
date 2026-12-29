# Feasibility decision · [#13](https://github.com/morshoto/trace/issues/13)

> document the D1 handoff

## Verification plan

Start after #9, #10 and #12. Use synthetic cases in Git and CI. Keep production changes and private records outside this study.

1. Check that each capability has a verdict and owner.
2. Check that input tiers cite field and attribution evidence.
3. Check that timings and inference limits trace to reports.
4. Check that D1 receives explicit compatibility rules.

Run `node --test research/v0.0.2/decision.test.mjs`. First confirm the missing decision table fails the suite. Write the decision record from reviewed reports. Refactor on green and rerun `node --test research/v0.0.2/*.test.mjs`.

Review the versioned decision against R1, R2, R3a and R3b. Separate observations from recommendations. Limit conclusions to exercised inputs.
