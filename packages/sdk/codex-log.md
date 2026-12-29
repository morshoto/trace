# Reading Codex confirmations

After sync, use the `log` on a successful private SDK inspection, CLI
`inspect --json` result or worker detail response. Validate the requested
key with `readReplay` before calling `matchReplies` or `unmatchedReplies`.
The [v3 contract](../../contracts/v3/replay.md) defines evidence references
and legacy behavior. A changed reader epoch requires another sync.

## Supported evidence

The Codex adapter projects accepted records after mirror and resume
deduplication. Physical lines retain their `lineN` IDs. Use the event and
item together under the session key and actor. Items from one record share
a timestamp, source location and order. Keep the event order even when
timestamps are equal or missing. Never add item counts to activity totals.

- A supported main-actor user message yields a prompt. A whole
  `codex_internal_context` envelope with source `goal` and a single
  `goal_objective` yields only that objective as context. Instructions,
  reasoning and omitted records yield neutral gaps. An assistant message
  needs an explicit `commentary` or `final_answer` phase for a progress or
  final label. An unphased message stays a message.
- A `request_user_input_async` function call carries a JSON argument string
  with a questions array. Use either `question` with labeled option objects
  or `title` with string options. Missing options allow a free-text answer.
  Reject dual prompt fields, blank labels and mixed option formats as gaps.
  Preserve question order, headers, labels and
  aligned descriptions. A bad item leaves a gap at its original index.
  The tool result acknowledges transport and supplies no answer.
- A whole `send_user_message_question_reply` user envelope contains an
  array. Each item has question text, answer text and a `questionItemId`
  tuple of tool name, call ID and zero-based question index. The tuple
  may itself be serialized JSON. Apply the [reader attribution checks](codex.md#resume-and-attribution)
  before matching. A child or unverified user role gives no observed
  developer evidence. Never scan prose or tool output
  for a quoted answer.
- A later reply needs the same scope, actor, call, index and exact question
  text. Preserve its own event, item and timestamp. One exact option match
  yields its index. Duplicate labels or multiple candidates are ambiguous.
  Other nonblank text remains free text. Keep unlinked replies at their
  recorded positions. Neither a match nor an acknowledgement grants consent.

The existing low-level reader still provides the legacy session for digest
verification. The indexed path masks provider context and confirmation
wrappers before returning private detail. Use the typed log to display
these items. Never publish the log or copy it to a shared projection.

## Reproduce

Run `pnpm build`, `pnpm exec vitest run packages/sdk/src/codex-log.test.ts`
and `node --test tests/replay/codex-log.test.mjs`. The
[invented sequence](../../fixtures/synthetic/v3/codex-log.jsonl) and its
[expected entries](../../fixtures/synthetic/v3/codex-log.golden.json)
include an acknowledgement, a resume, progress and replies in a different
order from the questions. The integration test also checks colliding
sessions, child replies, malformed arguments and unchanged source bytes.
These checks establish synthetic compatibility only.

The [title variant](../../fixtures/synthetic/v3/codex-title.jsonl) and its
labeled control must produce one choice at index 1 and no recorded action.
After building, run `pnpm exec vitest run packages/sdk/src/codex-title.test.ts`
and `node --test apps/dashboard/qa/title-parity.mjs` with the pinned Chromium
installed to compare resync, CLI, worker and offline decision cards.

The [authored variant](../../fixtures/synthetic/v3/codex-authored.jsonl)
supplies the prompt and delayed reply for both request formats. The same
browser test checks all four combinations. The highlight and the recorded
response refer to one developer choice. They do not establish adoption,
authorization or a later execution. Run
`pnpm exec vitest run packages/sdk/src/attribution.test.ts` for malformed
origins, inherited context, mirrors, retries and cache invalidation. Sync
before inspecting an older index to refresh the attribution rules.

## Goal context

A supported main session can contain a standalone `response_item` with
type `function_call_output`, name `goal_objective` and plain text output.
The namespace can be absent or `agent`. An optional valid call ID must
not pair with a pending tool call. Preserve paired results as tools.
A valid objective and the nested envelope above both display as Goal Prompt
with context ownership. Neither establishes a developer action.

[Codex 0.169.1 steering](https://github.com/openai/codex/blob/rust-v0.169.1/codex-rs/ext/goal/src/steering.rs)
provides the objective as untrusted context. Its
[context adapter](https://github.com/openai/codex/blob/rust-v0.169.1/codex-rs/context-fragments/src/additional_context.rs)
can emit the named output without a call ID and
[shorten the text](https://github.com/openai/codex/blob/rust-v0.169.1/codex-rs/utils/string/src/truncate.rs).
Keep a partial gap for a missing or blank body, unsupported shape, embedded
wrapper or explicit truncation marker. Never reconstruct omitted content.
Resume and provider identities suppress replays. Equal text alone does not
identify a duplicate. Resync old indexes before opening the timeline.

Use the [synthetic goals](../../fixtures/synthetic/v3/codex-goals.jsonl)
with `pnpm exec vitest run codex-goals.test.ts`, then run `pnpm build` and
`sh tests/browser-suite.sh goals 1` to check CLI, worker, resync and both
languages in the offline jump menu.
