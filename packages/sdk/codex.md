# Codex compatibility · #96

Use an explicitly authorized root. Put JSONL under a directory named
`codex` or use a `codex-` filename prefix as described by the discovery
adapter. Discovery reads files in place. No default home directory or
provider service is involved. This reader accepts one complete stream at a
time. It does not merge archives, separate fragments or unrelated roots.

The [R1 study](../../research/v0.0.2/codex.md) informs the synthetic probes
in [codex.test.ts](src/codex.test.ts). Run
`pnpm exec vitest run packages/sdk/src/codex.test.ts`. No live version is
certified. The reviewed synthetic-1 examples keep their frozen v1 outputs.
The synthetic-2 and 0.169.1 shapes and legacy missing version are view-only.
Other version strings emit unknown gaps. Mixed versions clear the version.
A missing initial session_meta, invalid session identity, conflicting
provider event identity, foreign session or divergent non-increasing
revision causes refusal.

## Resume and attribution

A session_meta starts a segment. Use the payload revision, envelope
revision or next ordinal, in that order. A 0.169.1 stream with no explicit
revision uses the count of non-replayed rows including segment headers.
This detects appends. A same-length rewrite still requires a source
fingerprint check by the index. Preserve the first physical line
(one-based across the file) and segment ordinal of each event. Skip exact
segment copies including their metadata. Across distinct segments collapse
a byte-identical, fully timestamped replay of the entire prior history and
exact repeats of an agent-scoped event ID. A partial overlap without IDs
cannot prove a replay. Keep separate positions and do not infer chronology
across files. Identical text alone never identifies a replayed segment.

Semantic event_msg user messages can supply developer attribution. For
0.169.1 segments, a main-actor response_item user message can also qualify.
The [writer](https://github.com/openai/codex/blob/c376cf7396eff83ce4c6ac61b9553df142e7a0be/codex-rs/core/src/session/mod.rs#L3994-L4019)
aligns each input_text block with a classification and [origin](https://github.com/openai/codex/blob/c376cf7396eff83ce4c6ac61b9553df142e7a0be/codex-rs/protocol/src/models/item_metadata.rs#L54-L86).
Under payload.internal_chat_message_metadata_passthrough, require one
content_item_kinds entry of `user.text` and one content_item_metadata
entry of `{"provenance":{"type":"user"}}` per block, in order. Missing
origin, unmatched lengths, legacy defaults and extra provenance fields
cannot establish authorship. Omit mixed classifications, hidden phases,
encrypted material and instruction, harness or tool content. Other
versions retain the earlier transport attribution rules.

Typed assistant output_text is visible. System and developer instructions
are context. Within one segment a semantic message replaces at most one
matching transport mirror with the same agent, inheritance status,
provider ID, role and text. Without
provider IDs, identical cross-channel observations may be ambiguous.
Unrecognized rows and malformed lines leave gaps.
Compaction leaves a compacted gap. Metadata, child and unfamiliar source
markers suppress developer attribution. Child status on a segment header
persists across later resumes. A source label cannot authenticate a user.

## SDK reader details

Session v1 and Activity v2 stay strict. The optional SDK details array is
scoped to this read and keyed by event ID. Existing consumers can ignore it.
For function and custom tools, a call stores its name in the tool output
field and omits arguments. A result stores text or joined input_text
blocks. Both carry the call ID. The result links to a preceding open call
for the same agent and call ID when available. Use details.tool.kind to
distinguish call from result, including orphaned results.

A valid token_count snapshot immediately following an assistant message
or tool within the same segment sets cumulative usage on that message or
tool detail. Consecutive observations replace the snapshot, including zero.
An unattached count leaves a gap. Missing usage stays unknown.
