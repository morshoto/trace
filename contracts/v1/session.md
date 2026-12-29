# Trace v1 · session · [#14](https://github.com/morshoto/trace/issues/14)

## Verification plan

Check both providers and a resumed conversation. Reject duplicate identities, invalid order, unsupported versions, foreign parents and incorrect tool attribution. Preserve gaps and unknown usage.

Run `node --test contracts/v1/session.test.mjs` before implementation. Confirm the missing behavior fails, implement it, then refactor and rerun all contract tests. Use only synthetic inputs.

## AC1

[Session, Message and ToolEvent](./session.mjs) are executable strict schemas. See the resumed [Codex](./examples/codex.json), [Claude](./examples/claude.json) and [invalid parent](./examples/invalid.json) cases. A session ID is provider-native. Scope event IDs by provider, session and revision. Adapters must preserve the original segment and line on resume. Use provider UUID, agent and block index where available, otherwise derive an ID from stable source coordinates. Never deduplicate by message text. Collapse exact replays before validation and reject conflicting IDs.

Order is zero-based replay order. Parent edges point backward within the session. Emit a gap for a missing ancestor, unsupported event, compaction or partial line. Keep uncertain speakers unknown and child prompts as context. A source agent identifies child activity and cannot support a developer message. Source identity uses the agent, provider UUID (or segment and line), and block index (default zero). Reusing it under a new event ID fails validation. Never parse tool results as developer statements. Absent usage means unknown. Do not sum cumulative snapshots. A null provider version means unverified input. Record model on the message where known.

Version 1 follows the [joint freeze and migration policy](../../docs/TRD.md). Unknown keys and versions fail closed. Introduce incompatible fields in a new version, migrate copies and keep v1 readers until both teams pass fixture replay. This contract does not certify installed provider versions.
