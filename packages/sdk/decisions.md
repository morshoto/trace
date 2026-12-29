# Local proposal and response analysis

Run `analyzeDecisions(log)` on a scoped [private replay](../../contracts/v3/replay.md).
The SDK performs a deterministic local analysis. It never runs an action,
sends evidence to a model, awards a score or authorizes an operation.

## Read a decision

Use the session key and decision ID together. The ID is `d_<event>_<item>`
from the proposal. Multiple questions in one event have separate IDs. An
option index is always relative to its own question. Call IDs and question
indices are retained for confirmation views. Resolve each EvidenceSpan with
`resolveExcerpt(log, span)` on the SDK side and display the returned text
verbatim. Read the timestamp from the referenced event. Keep the original
reply at its own place in the conversation.

The fields answer separate questions.

- `proposal` and `options` point to the assistant's words in source order.
- `status` describes a recorded confirmation or a linked statement.
  Pending means no supported response. Ambiguous can mean repeated labels,
  conflicting replies or multiple requests sharing an identity. In the last
  case a response cannot be attributed to one request and stays unlinked.
- `responses` retains observed main-actor replies and any subsequent
  supported correction. Only a unique exact choice has a selected index.
  An ambiguous candidate never gets a check mark. An empty array does
  not imply approval.
- `state` is a conservative inference. It remains proposal unless a
  recognized action has a developer citation. A choice can be recorded
  without inferring adoption. A reported verification is a claim. Use
  separate execution evidence to discuss observed outcomes.
- `action` cites the response supporting the current inference. A later
  explicit revision supersedes a choice without overwriting its response.
  `rationale` cites only an explicit reason following a supported statement
  or free-text answer. No reason is inferred from an offered label.

## Limits and validation

The pass handles structured confirmations and a deliberately short set of
English and Japanese proposal and action forms. It leaves other wording
unclassified. A direct statement must have a single open proposal. A gap,
an unrelated message or competing proposals prevent an automatic link.
An explicit reply can span intervening progress through its scoped call and
index. The pass never guesses a correction target in a multi-answer record.

Use `readDecisions(log, candidate)` to reject a changed set of inferred states
or citations. The caller must validate the independently requested replay
key and bind cached results to the input digest, extractor version and
correction revision. Coordinates alone cannot detect equal-length edits.
Keep the output private.

Run `pnpm exec vitest run packages/sdk/src/decisions.test.ts` for the
[nine research labels](../../research/v0.0.2/inference.mjs), the
[English and Japanese cases](../../fixtures/synthetic/v3/decisions.json)
and the [delayed Codex replay](../../fixtures/synthetic/v3/codex-log.jsonl).
The research cases are fixed regression examples. They do not estimate
performance on new conversations.
