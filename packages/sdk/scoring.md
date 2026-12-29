# Scoring one session

Use the [evaluation profile](profile.md) with the same inspected replay
and [correction overlay](src/corrections.ts) throughout an evaluation.
These SDK operations do not run a provider, open an index or change a
source. The local worker must check the active revision, correction scope
and policy before sending any excerpts and again before accepting results.

## Eligible observations

Call `scoringEvidence(log, overlay)` on the worker. A candidate contains a
local v3 span, its exact text, an opaque ID, a kind and optional correction
context. Keep spans local. Limit the evaluator to the selected excerpts
and require returned IDs to belong to that selection. IDs are references,
not authorization. They depend on the correction scope and revision, the
original location, behavior and excerpt. After edits, exclusions, undo or
resync, obtain a current overlay and regenerate the selection.

Only observed main-actor developer text can qualify. The reader and
decision matcher determine roles and reply identity. Unmatched or ambiguous
replies, assistant proposals, goals, child activity, tools, usage, model
identity and skill-file references do not establish a developer action.
An exclusion removes the linked responses. A replacement rationale stays
separate from quoted source. A superseded rationale cannot support a fresh
score. UI translations and folded rows have no effect.

## Validating a result

Call `scoreProfile(profile, log, overlay, observations)`. Supply an array
with exactly one row per profile metric in any order. Each row has an
`id`, a `score` from 0 through 100 or null, an `evidence` array of distinct
issued IDs and a nonblank `explanation` of at most 4,000 UTF-16 code units.
A numeric score requires a citation. A missing score requires no citations.
With no candidates, pass an empty array to return all axes as insufficient
without inference.

Scores retain profile order, labels, original v3 evidence spans, session
key and correction revision. Use `resolveExcerpt` against the original
replay to inspect the source. A bare choice alone supports only decisions
at 50 in the default profile. A team may define a different choice
criterion. Never treat a selection alone as a stated reason, execution,
consent or verification. A valid citation proves provenance. The evaluator
and reviewer must still check whether its meaning supports the assessment.

## Local weight changes

Use `reweightScores(scores, weights)` on a previously validated worker
result. Supply one own key per metric ID and relative weights between 0
and 100 with at least one positive value. The function returns a separate
snapshot and retains evidence and explanations. A different prompt,
criterion, source or correction requires a fresh assessment.

The total divides the weighted observed score by observed weight. Coverage
is the fraction of configured weight that was observed. The observed count
includes explicit zeros and scores on zero-weight axes. With no usable
weight the total is null, coverage is zero and status is insufficient.
An 80 on weight 60 and a missing score on weight 40 yields 80, coverage
0.6 and one observed metric. Weights 1 and 3 keep the total at 80 and
change coverage to 0.25.

Run `pnpm exec vitest run packages/sdk/src/scoring.test.ts` for numerical
examples, rejection controls and a correction round trip on invented data.
