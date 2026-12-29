# Trace v1 · evaluation · [#15](https://github.com/morshoto/trace/issues/15)

## Verification plan

Check attribution, corrections and dangling evidence against AC2. Verify cancellation, observed zero, missing weight, reruns and incompatible profiles against AC3–4.

Run `node --test contracts/v1/evaluation.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.

## AC2–4

Combine [review fields](./examples/review.json) with the [session](./examples/codex.json) under session. Review is the validation boundary. IDs resolve only within this session revision. Only assistant events support proposals. A linked suggestion must precede the decision it explains. Other states and observed scores require developer messages. Corrections form a separate overlay. Exclude removes a decision from future selection, correct replaces its rationale. Keep prior runs immutable and rerun after a correction.

A run ID is unique within this revision. Time is Unix milliseconds. A complete run has usable weight. Pending, error and cancelled runs have no metrics. Insufficient means no usable weight. Scores use 0–100, null means missing. Divide weighted scores by observed weight only. Coverage uses all configured weights. Zero remains observed. Use summary only after Review validation.

Growth takes the latest completion per provider and session, breaking ties by input order. Compare only matching profile IDs and versions, prompt and configuration hashes, model, ordered metric IDs, weights and observed masks. Hash labels here are synthetic. Producers must derive them from the evaluated prompt and canonical configuration. Split incompatible series before requesting growth.
