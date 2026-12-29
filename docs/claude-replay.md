# Claude Code replay for Session Explorer

The SDK reads one explicitly selected JSONL source at a time. Test the
[adapter](../packages/sdk/src/claude.ts) with
`pnpm exec vitest run packages/sdk/src/claude.test.ts`. All cases are
invented. The [research notes](../research/v0.0.2/claude.md) describe
the limits of prior observations. No installed release is certified.

## Input and ordering

A summary header still selects the existing synthetic-1 fixture layout.
A headerless source can begin with metadata. Its first user or assistant
envelope with a valid sessionId establishes session identity. Unsupported
records and damaged lines yield gaps. A foreign session ID or conflicting
reuse of an agent and UUID refuses the source. Exact replay of an envelope
retains its original line, block positions and order, including siblings
sharing a parent. Distinct messages with identical text remain distinct.

For headerless input lacking an explicit revision, the event count (at
least one) advances on append. A same-size rewrite can retain this number.
Check a snapshot digest covering session, activity and details before
serving cached detail across a rescan. Keep projects and roots separate.

## Private evidence

Matching user and assistant roles in the 2.1.231 layout or reviewed
synthetic-1 format receive ordinary speaker labels. Unrecognized versions
are view-only with unknown authorship. Child and meta prompts are context.
In local records, orphaned user text and text mixed with tool output have
unknown authorship. Legacy synthetic speaker expectations stay unchanged, including the
null-version summary case that remains view-only.
A missing or later ancestor creates a missing-parent gap. Resolved v1
parents point to the earlier envelope's final block, preferring the same
agent before falling back to the main branch.

The reader returns private details keyed by event ID alongside the frozen
v1 session and v2 activity. parentUuid retains a valid original edge even
when unresolved. Match tool calls and results by session, agent and callId
using tool.kind for direction. The tool event carries the name for a call
and plain text for a result. Inputs and non-text payloads are excluded.
Malformed blocks become gaps in place. An assistant's observed input,
output and optional cache creation and read tokens are counted once on
the first valid message or tool detail. Incomplete totals stay absent.
These fields do not grant evaluation or disclosure permission.
