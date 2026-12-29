# Verification evidence for one decision

Use `verifyDecision(log, decision, links)` on the private SDK side. The
[v3 replay](../../contracts/v3/replay.md) carries an independently scoped
session key. Pass the proposal span and its `d_<event>_<item>` decision ID
from #107. Each check in `VerificationLinks` has a suggested action, reported
outcomes and zero or more explicit execution references. Also supply the
hypotheses and unresolved risk spans associated with this decision.

The caller supplies the semantic links, including which statement reports
a pass, failure or inconclusive result. The SDK validates the references
and derives observed status from the execution records. It never searches
for command names in prose, runs a command, or infers a link from timestamps,
proximity, skill references or matching names. Keep unresolved links out of
the input. If evidence is stale, refresh the active revision before trying
again. An invalid reference rejects the entire result.

## Reading the result

- `suggested` means there is no linked execution. A report alone leaves
  the check in this state.
- `attempted` means the latest linked execution has no recorded exit.
- `failed` and `confirmed` describe a recorded nonzero or zero process exit
  respectively. They do not establish a test's semantic validity, developer
  adoption, consent, risk resolution or a skill invocation.
- Results cite the complete session key on the assessment and the #173
  execution ID and event on each observation. A structured terminal event
  can have an omitted text body. Its typed exit is still available.
- Reports retain exact spans and speaker roles. Only observed main-actor
  statements are eligible. Offered options, goals and gaps cannot report
  success. Source order determines the latest attempt, even for equal
  timestamps. Contradictory outcomes set `conflict`, and every attempt
  remains available. Risks stay open and retain their source citations.

The [invented replay](../../fixtures/synthetic/v3/verification.json)
includes a report of success, a failed execution, an unrelated successful
command, an inconclusive check and a successful retry. Compare its
[expected assessment](../../fixtures/synthetic/v3/verification.expected.json)
with `pnpm exec vitest run packages/sdk/src/verification.test.ts`. The
fixture uses the #106 wire types so the check can run before #107 and #173
are integrated. Repeat on their real synthetic producer outputs for #113.
